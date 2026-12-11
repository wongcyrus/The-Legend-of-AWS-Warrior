import React, { Component } from "react";
import { Dropdown } from "react-bootstrap";
import Aws from "../../lib/Aws";
import { renderMarkdown, handleMarkdownCopyClick } from "../../lib/markdown";
import { wsUrl, statefulGameId } from "../../Constant";
import Spinner from "react-bootstrap/Spinner";

class Playground extends Component {
  constructor(props) {
    super(props);
    this.state = {
      dropdownData: [], // Initialize an empty array to hold the dropdown data
      selectedItem: null, // Initialize the selected item to null,
      testResult: null,
      loading: false,
      wsStatus: "",
      sources: [],
      wsPath: "/ws",
      selectedSource: localStorage.getItem("aws-warrior:python-source") || statefulGameId || "sample",
      categoryFilter: "ALL",
      archetypeFilter: "ALL",
      difficultyFilter: "ALL",
      serviceFilter: "ALL",
      taskFontSize: this._loadTaskFontSize(),
    };
  }

  _loadTaskFontSize = () => {
    const raw = Number(localStorage.getItem("aws-warrior:v2:task-font-size"));
    if (Number.isFinite(raw) && raw >= 12 && raw <= 28) return raw;
    return 16;
  };

  _setTaskFontSize = (next) => {
    const clamped = Math.max(12, Math.min(28, Math.round(next)));
    localStorage.setItem("aws-warrior:v2:task-font-size", String(clamped));
    this.setState({ taskFontSize: clamped });
  };

  _resolvedWsUrl = () => {
    if (this.props.wsUrl) return this.props.wsUrl;
    if (wsUrl) return wsUrl;
    if (typeof window !== "undefined") {
      return `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}${this.state.wsPath || "/ws"}`;
    }
    return null;
  };

  _sendStatefulWsCommand = (payload, timeoutMs = 600000) => {
    const apiKey = localStorage.getItem("api_key");
    const targetWsUrl = this._resolvedWsUrl();
    if (!targetWsUrl || !apiKey) {
      return Promise.reject(new Error("Missing WebSocket endpoint or API key"));
    }
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(targetWsUrl);
      const requestId = `pg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const timer = setTimeout(() => {
        socket.close();
        reject(new Error("Stateful WebSocket request timed out."));
      }, timeoutMs);

      socket.onopen = () => {
        socket.send(
          JSON.stringify({
            game: this.state.selectedSource || statefulGameId || "game01",
            apiKey,
            requestId,
            ...payload,
          })
        );
      };
      socket.onerror = () => {
        clearTimeout(timer);
        reject(new Error("Stateful WebSocket error."));
      };
      socket.onmessage = (evt) => {
        let msg;
        try {
          msg = JSON.parse(evt.data);
        } catch {
          return;
        }
        if (msg?.status === "ERROR" && msg?.message) {
          clearTimeout(timer);
          socket.close();
          reject(new Error(msg.message));
          return;
        }
        if (msg?.type !== "game_status") return;
        if (msg.request_id && msg.request_id !== requestId) return;
        const data = msg.data || {};
        if (data.status === "RUNNING") {
          this.setState({ wsStatus: data.message || "Running..." });
          return;
        }
        clearTimeout(timer);
        socket.close();
        if (data.status === "ERROR") {
          reject(new Error(data.message || "Stateful grader error"));
          return;
        }
        resolve(data);
      };
    });
  };

  _loadTasksForSelection = (source, keepStatus = "") => {
    this.setState({
      selectedItem: null,
      testResult: null,
      dropdownData: [],
      categoryFilter: "ALL",
      archetypeFilter: "ALL",
      difficultyFilter: "ALL",
      serviceFilter: "ALL",
    });
    if (!localStorage.getItem("api_key")) {
      alert("Please set the key first!");
      return;
    }
    this.setState({ loading: true, wsStatus: keepStatus || `Loading stateful tasks (${source})...` });
    this._sendStatefulWsCommand({ action: "accessible-list", game: source }, 30000)
      .then((data) => {
        this.setState({
          dropdownData: Array.isArray(data.tasks) ? data.tasks : [],
          loading: false,
          wsStatus: keepStatus,
        });
      })
      .catch((error) => {
        console.error(error);
        this.setState({ loading: false, wsStatus: error.message || "" });
      });
  };

  handleSourceChange = (sourceId) => {
    localStorage.setItem("aws-warrior:python-source", sourceId);
    this.setState({ selectedSource: sourceId }, () => {
      this._loadTasksForSelection(sourceId);
    });
  };

  componentDidMount() {
    if (!localStorage.getItem("api_key")) {
      alert("Please set the key first!");
      return;
    }
    const aws = new Aws();
    const shouldCheck = this.props.checkGraderOptions ?? true;
    const optionsUrl = shouldCheck ? aws.getApiUrl("grader-options") : null;
    if (optionsUrl) {
      fetch(optionsUrl, {
        headers: { "x-api-key": localStorage.getItem("api_key") },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((opts) => {
          const py = opts?.backends?.find((b) => b.id === "python");
          const sources = Array.isArray(py?.sources) ? py.sources : [];
          if (sources.length > 0) {
            const selectedSource = sources.some((s) => s.id === this.state.selectedSource)
              ? this.state.selectedSource
              : (opts.defaultSource || sources[0].id);
            localStorage.setItem("aws-warrior:python-source", selectedSource);
            this.setState(
              { sources, wsPath: py?.wsPath || "/ws", selectedSource },
              () => this._loadTasksForSelection(selectedSource)
            );
            return;
          }
          this._loadTasksForSelection(this.state.selectedSource);
        })
        .catch(() => {
          this._loadTasksForSelection(this.state.selectedSource);
        });
      return;
    }

    this._loadTasksForSelection(this.state.selectedSource);
  }

  handleDropdownChange = (event) => {
    console.log("Event:", event);
    const selectedItem = event; // Get the selected item from the event
    this.setState({ selectedItem }); // Update the selected item in the state
  };

  handleTestButtonClick = () => {
    this.setState({ testResult: null });
    if (!this.state.selectedItem || !this.state.dropdownData) return;
    const dropdownDataByName = this.state.dropdownData.find(
      (item) => item.name === this.state.selectedItem
    );
    if (!dropdownDataByName) return;

    const taskId = dropdownDataByName.task_id || dropdownDataByName.name;
    const nextAction =
      dropdownDataByName.status === "in_progress"
        ? { action: "accessible-run", task_id: taskId, game: this.state.selectedSource }
        : { action: "accessible-start", task_id: taskId, game: this.state.selectedSource };
    this.setState({ loading: true, wsStatus: "Running phase..." });
    this._sendStatefulWsCommand(nextAction)
      .then((data) => {
        const updated = this.state.dropdownData.map((item) =>
          item.name === this.state.selectedItem
            ? {
                ...item,
                instruction: data.task_description || item.instruction,
                status: data.status === "COMPLETED" ? "completed" : "in_progress",
                current_phase: data.current_phase,
              }
            : item
        );
        const result = {
          isSuccess: data.status === "COMPLETED",
          testResults: {
            [dropdownDataByName.filter || taskId]:
              data.points_earned ?? data.total_points ?? 0,
          },
          logUrl: data.report_url || "",
          jsonResultUrl: data.report_url || "",
          xmlResultUrl: data.report_url || "",
        };
        this.setState({
          dropdownData:
            data.status === "COMPLETED"
              ? updated.filter((i) => i.name !== this.state.selectedItem)
              : updated,
          testResult: result,
          loading: false,
          wsStatus: data.message || "",
        });
      })
      .catch((error) => {
        console.error("Stateful WS Error:", error);
        this.setState({ loading: false, wsStatus: error.message || "" });
      });
  };

  handleResetTask = () => {
    const { selectedItem, selectedSource } = this.state;
    if (!selectedItem) return;
    if (!window.confirm("Reset this stateful task? CloudFormation will delete old stacks in the background and your next run will use a fresh stack name.")) {
      return;
    }
    this.setState({ loading: true, wsStatus: `Resetting ${selectedItem}...` });
    this._sendStatefulWsCommand({ action: "reset", game: selectedSource, task_id: selectedItem }, 60000)
      .then((data) => {
        const msg = data.message || "Task reset.";
        this.setState({ loading: false, wsStatus: msg, testResult: null });
        this._loadTasksForSelection(selectedSource, msg);
      })
      .catch((error) => {
        this.setState({ loading: false, wsStatus: error.message || "Reset failed." });
      });
  };

  handleSkipTask = () => {
    const { selectedItem, selectedSource } = this.state;
    if (!selectedItem) return;
    if (!window.confirm("Skip this stateful task (0 marks) and continue?")) {
      return;
    }
    this.setState({ loading: true, wsStatus: `Skipping ${selectedItem}...` });
    this._sendStatefulWsCommand({ action: "skip", game: selectedSource, task_id: selectedItem }, 60000)
      .then((data) => {
        const msg = data.message || "Task skipped.";
        this.setState({ loading: false, wsStatus: msg, testResult: null, selectedItem: null });
        this._loadTasksForSelection(selectedSource, msg);
      })
      .catch((error) => {
        this.setState({ loading: false, wsStatus: error.message || "Skip failed." });
      });
  };

  render() {
    const { dropdownData, selectedItem, testResult, loading } = this.state; // Retrieve the dropdown data and selected item from the state
    let selectedItemDetails
    if (Array.isArray(dropdownData)) {
      selectedItemDetails = dropdownData.find(
        (item) => item.name === selectedItem
      );
    } else {
      console.log("dropdownData is not an array");
    }
    
    const validDropdownData = Array.isArray(dropdownData) ? dropdownData : [];
    const categories = Array.from(
      new Set(validDropdownData.map((i) => i.category).filter(Boolean))
    ).sort();
    const archetypes = Array.from(
      new Set(validDropdownData.map((i) => i.task_type).filter(Boolean))
    ).sort();
    const difficulties = Array.from(
      new Set(validDropdownData.map((i) => i.difficulty).filter(Boolean))
    ).sort();
    const services = Array.from(
      new Set(
        validDropdownData.flatMap((i) => (Array.isArray(i.services) ? i.services : [])).filter(Boolean)
      )
    ).sort();
    const hasMetadataFilters =
      categories.length > 0 || archetypes.length > 0 || services.length > 0;

    const filteredDropdownData = validDropdownData.filter((item) => {
      if (this.state.categoryFilter !== "ALL" && item.category !== this.state.categoryFilter) {
        return false;
      }
      if (this.state.archetypeFilter !== "ALL" && item.task_type !== this.state.archetypeFilter) {
        return false;
      }
      if (this.state.difficultyFilter !== "ALL" && item.difficulty !== this.state.difficultyFilter) {
        return false;
      }
      if (
        this.state.serviceFilter !== "ALL" &&
        !(Array.isArray(item.services) && item.services.includes(this.state.serviceFilter))
      ) {
        return false;
      }
      return true;
    });

    const pySources = this.state.sources || [];
    const showSourcePicker = pySources.length > 1;

    return (
      <div>
        <h2>Tasks</h2>
        {showSourcePicker && (
          <div style={{ marginBottom: "1rem", display: "flex", gap: "1rem", flexWrap: "wrap" }}>
            <Dropdown onSelect={this.handleSourceChange}>
              <Dropdown.Toggle variant="info" id="dropdown-source">
                Lab Pack:{" "}
                {(pySources.find((s) => s.id === this.state.selectedSource)?.label) ||
                  this.state.selectedSource}
              </Dropdown.Toggle>
              <Dropdown.Menu>
                {pySources.map((s) => (
                  <Dropdown.Item key={s.id} eventKey={s.id}>
                    {s.label || s.id}
                  </Dropdown.Item>
                ))}
              </Dropdown.Menu>
            </Dropdown>
          </div>
        )}
        {hasMetadataFilters && (
          <div
            style={{ marginBottom: "1rem", display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center" }}
            aria-label="Task metadata filters"
          >
            {categories.length > 0 && (
              <select
                className="form-select form-select-sm"
                style={{ width: "auto" }}
                aria-label="Filter by category"
                value={this.state.categoryFilter}
                onChange={(e) => this.setState({ categoryFilter: e.target.value, selectedItem: null })}
              >
                <option value="ALL">All Categories ({validDropdownData.length})</option>
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            )}
            {archetypes.length > 0 && (
              <select
                className="form-select form-select-sm"
                style={{ width: "auto" }}
                aria-label="Filter by archetype"
                value={this.state.archetypeFilter}
                onChange={(e) => this.setState({ archetypeFilter: e.target.value, selectedItem: null })}
              >
                <option value="ALL">All Types</option>
                {archetypes.map((t) => (
                  <option key={t} value={t}>{t.toUpperCase()}</option>
                ))}
              </select>
            )}
            {difficulties.length > 1 && (
              <select
                className="form-select form-select-sm"
                style={{ width: "auto" }}
                aria-label="Filter by difficulty"
                value={this.state.difficultyFilter}
                onChange={(e) => this.setState({ difficultyFilter: e.target.value, selectedItem: null })}
              >
                <option value="ALL">All Difficulties</option>
                {difficulties.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            )}
            {services.length > 0 && (
              <select
                className="form-select form-select-sm"
                style={{ width: "auto" }}
                aria-label="Filter by AWS service"
                value={this.state.serviceFilter}
                onChange={(e) => this.setState({ serviceFilter: e.target.value, selectedItem: null })}
              >
                <option value="ALL">All Services</option>
                {services.map((s) => (
                  <option key={s} value={s}>{s.toUpperCase()}</option>
                ))}
              </select>
            )}
            <span className="text-muted small">
              Showing {filteredDropdownData.length} / {validDropdownData.length} tasks
            </span>
          </div>
        )}
        <Dropdown onSelect={this.handleDropdownChange}>
          <Dropdown.Toggle variant="success" id="dropdown-basic">
            {selectedItemDetails?.title || selectedItem || "Select a Task"}
          </Dropdown.Toggle>
          <Dropdown.Menu style={{ maxHeight: "360px", overflowY: "auto" }}>
            {filteredDropdownData.map((item) => (
              <Dropdown.Item key={item.name} eventKey={item.name}>
                <span>{item.title || item.name}</span>
                {(item.task_type || item.estimated_minutes) && (
                  <span className="text-muted small ms-2">
                    [{[item.task_type, item.estimated_minutes ? `~${item.estimated_minutes}m` : ""].filter(Boolean).join(" · ")}]
                  </span>
                )}
              </Dropdown.Item>
            ))}
          </Dropdown.Menu>
        </Dropdown>
        {selectedItemDetails && (
          <div style={{ marginTop: "1rem" }}>
            <h3>{selectedItemDetails.title || "Details"}</h3>
            <p className="text-muted small mb-2">ID: {selectedItemDetails.name}</p>
            {(selectedItemDetails.category ||
              selectedItemDetails.task_type ||
              selectedItemDetails.difficulty ||
              selectedItemDetails.estimated_minutes ||
              (selectedItemDetails.services && selectedItemDetails.services.length > 0)) && (
              <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
                {selectedItemDetails.category && (
                  <span className="badge bg-primary">{selectedItemDetails.category}</span>
                )}
                {selectedItemDetails.task_type && (
                  <span className="badge bg-info text-dark">
                    {selectedItemDetails.task_type.toUpperCase()}
                  </span>
                )}
                {selectedItemDetails.difficulty && (
                  <span className="badge bg-secondary">{selectedItemDetails.difficulty}</span>
                )}
                {selectedItemDetails.estimated_minutes > 0 && (
                  <span className="badge bg-dark">~{selectedItemDetails.estimated_minutes} min</span>
                )}
                {selectedItemDetails.setup_seconds_estimate > 0 && (
                  <span className="badge bg-light text-dark border">
                    Setup ~{selectedItemDetails.setup_seconds_estimate}s
                  </span>
                )}
                {(selectedItemDetails.services || []).map((svc) => (
                  <span key={svc} className="badge bg-warning text-dark">
                    {svc.toUpperCase()}
                  </span>
                ))}
              </div>
            )}
            <div>
              <div className="task-instruction-toolbar">
                <strong>Instruction:</strong>
                <div className="task-font-controls" role="group" aria-label="Task instruction text size">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary"
                    aria-label="Decrease task text size"
                    disabled={this.state.taskFontSize <= 12}
                    onClick={() => this._setTaskFontSize(this.state.taskFontSize - 2)}
                  >
                    A-
                  </button>
                  <span className="task-font-readout" aria-live="polite">
                    {Math.round((this.state.taskFontSize / 16) * 100)}%
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary"
                    aria-label="Increase task text size"
                    disabled={this.state.taskFontSize >= 28}
                    onClick={() => this._setTaskFontSize(this.state.taskFontSize + 2)}
                  >
                    A+
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary"
                    aria-label="Reset task text size"
                    disabled={this.state.taskFontSize === 16}
                    onClick={() => this._setTaskFontSize(16)}
                  >
                    Reset
                  </button>
                </div>
              </div>
              <div
                className="task-markdown"
                style={{ "--task-font-size": `${this.state.taskFontSize}px` }}
                onClick={handleMarkdownCopyClick}
                dangerouslySetInnerHTML={{
                  __html: renderMarkdown(selectedItemDetails.instruction),
                }}
              />
            </div>
            <button onClick={this.handleTestButtonClick} className="btn btn-primary" disabled={loading}>Test</button>
            <button onClick={this.handleResetTask} className="btn btn-outline-warning ms-2" disabled={loading}>
              Reset Task
            </button>
            <button onClick={this.handleSkipTask} className="btn btn-outline-secondary ms-2" disabled={loading}>
              Skip Task
            </button>
          </div>
        )}
        {testResult && (
          <div>
            <h3>Test Result</h3>
            {Object.entries(testResult.testResults).map(([key, value]) => (
              <p key={key}>
                {key}: {value} Marks
              </p>
            ))}
            <p>
              <a href={testResult.logUrl} target="blank">
                Log
              </a>
            </p>
            <p>
              <a href={testResult.jsonResultUrl} target="blank">
                JSON Log
              </a>
            </p>
            <p>
              <a href={testResult.xmlResultUrl} target="blank">
                XML Log
              </a>
            </p>
          </div>
        )}
        {loading && (
          <Spinner animation="border" role="status">
            <span className="visually-hidden">Loading...</span>
          </Spinner>
        )}
        {this.state.wsStatus && <p>{this.state.wsStatus}</p>}
      </div>
    );
  }
}
export default Playground;
