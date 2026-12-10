import React, { Component } from "react";
import { Dropdown } from "react-bootstrap";
import Aws from "../../lib/Aws";
import { renderMarkdown } from "../../lib/markdown";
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
      backends: [],
      selectedBackend: localStorage.getItem("aws-warrior:backend") || (wsUrl ? "python" : "csharp"),
      selectedSource: localStorage.getItem("aws-warrior:python-source") || statefulGameId || "game01",
      categoryFilter: "ALL",
      archetypeFilter: "ALL",
      difficultyFilter: "ALL",
      serviceFilter: "ALL",
    };
  }

  _resolvedWsUrl = () => {
    if (wsUrl) return wsUrl;
    const py = this.state.backends.find((b) => b.id === "python");
    if (py && py.wsPath && typeof window !== "undefined") {
      return `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}${py.wsPath}`;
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

  _loadTasksForSelection = (backend, source, keepStatus = "") => {
    this.setState({
      selectedItem: null,
      testResult: null,
      dropdownData: [],
      categoryFilter: "ALL",
      archetypeFilter: "ALL",
      difficultyFilter: "ALL",
      serviceFilter: "ALL",
    });
    if (backend === "python" && this._resolvedWsUrl()) {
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
      return;
    }

    const aws = new Aws();
    const urlWithQueryParams = aws.getApiUrl("game");
    if (!urlWithQueryParams) {
      return;
    }
    urlWithQueryParams.searchParams.append("mode", "");

    fetch(urlWithQueryParams, {
      headers: {
        "x-api-key": localStorage.getItem("api_key")
      }
    })
      .then((response) => response.json())
      .then((data) => {
        console.log(data);
        this.setState({ dropdownData: Array.isArray(data) ? data : [], wsStatus: data?.message || "" });
      })
      .catch((error) => {
        console.error(error);
      });
  };

  handleBackendChange = (backendId) => {
    const chosen = this.state.backends.find((b) => b.id === backendId);
    const sources = chosen?.id === "python" && Array.isArray(chosen.sources) ? chosen.sources : [];
    const nextSource =
      sources.some((s) => s.id === this.state.selectedSource)
        ? this.state.selectedSource
        : (sources[0]?.id || this.state.selectedSource);
    localStorage.setItem("aws-warrior:backend", backendId);
    if (nextSource) localStorage.setItem("aws-warrior:python-source", nextSource);
    this.setState({ selectedBackend: backendId, selectedSource: nextSource }, () => {
      this._loadTasksForSelection(backendId, nextSource);
    });
  };

  handleSourceChange = (sourceId) => {
    localStorage.setItem("aws-warrior:python-source", sourceId);
    this.setState({ selectedSource: sourceId }, () => {
      this._loadTasksForSelection("python", sourceId);
    });
  };

  componentDidMount() {
    const aws = new Aws();
    const shouldCheck = this.props.checkGraderOptions ?? Boolean(wsUrl);
    const optionsUrl = shouldCheck ? aws.getApiUrl("grader-options") : null;
    if (optionsUrl && localStorage.getItem("api_key")) {
      fetch(optionsUrl, {
        headers: { "x-api-key": localStorage.getItem("api_key") },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((opts) => {
          if (opts && Array.isArray(opts.backends) && opts.backends.length > 0) {
            const backendIds = opts.backends.map((b) => b.id);
            const selectedBackend = backendIds.includes(this.state.selectedBackend)
              ? this.state.selectedBackend
              : (opts.defaultBackend || backendIds[0]);
            const py = opts.backends.find((b) => b.id === "python");
            const sources = py?.sources || [];
            const selectedSource = sources.some((s) => s.id === this.state.selectedSource)
              ? this.state.selectedSource
              : (opts.defaultSource || sources[0]?.id || this.state.selectedSource);
            localStorage.setItem("aws-warrior:backend", selectedBackend);
            if (selectedSource) localStorage.setItem("aws-warrior:python-source", selectedSource);
            this.setState(
              { backends: opts.backends, selectedBackend, selectedSource },
              () => this._loadTasksForSelection(selectedBackend, selectedSource)
            );
            return;
          }
          this._loadTasksForSelection(this.state.selectedBackend, this.state.selectedSource);
        })
        .catch(() => {
          this._loadTasksForSelection(this.state.selectedBackend, this.state.selectedSource);
        });
      return;
    }

    this._loadTasksForSelection(this.state.selectedBackend, this.state.selectedSource);
  }

  handleDropdownChange = (event) => {
    console.log("Event:", event);
    const selectedItem = event; // Get the selected item from the event
    this.setState({ selectedItem }); // Update the selected item in the state
  };

  handleTestButtonClick = () => {
    this.setState({ testResult: null });
    // Handle the test button click here
    console.log("Selected Item:", this.state.selectedItem);
    if (this.state.selectedItem && this.state.dropdownData) {
      const dropdownDataByName = this.state.dropdownData.find(
        (item) => item.name === this.state.selectedItem
      );
      console.log("Dropdown Data by Name:", dropdownDataByName);

      if (this.state.selectedBackend === "python" && this._resolvedWsUrl()) {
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
        return;
      }

      const aws = new Aws();
      const urlWithQueryParams = aws.getApiUrl("grader");
      if (!urlWithQueryParams) {
        return;
      }
      urlWithQueryParams.searchParams.append(
        "filter",
        dropdownDataByName.filter
      );
      this.setState({ loading: true });
      fetch(urlWithQueryParams, {
        headers: {
          "x-api-key": localStorage.getItem("api_key")
        }
      })
        .then((response) => response.json())
        .then((result) => {
          this.setState({ testResult: result });
          if (result.isSuccess) {
            let index = this.state.dropdownData.findIndex(
              (item) => item.name === this.state.selectedItem
            );
            console.log("Index:", index);
            if (index !== -1) {
              let newArray = [...this.state.dropdownData];
              newArray.splice(index, 1);
              this.setState({ dropdownData: newArray });
            }
          }
          this.setState({ loading: false });
        })
        .catch((error) => {
          console.error("Error:", error);
          this.setState({ loading: false });
        });
    }
  };

  handleResetTask = () => {
    const { selectedItem, selectedSource, selectedBackend } = this.state;
    if (selectedBackend !== "python" || !selectedItem) return;
    if (!window.confirm("Reset this stateful task? CloudFormation will delete old stacks in the background and your next run will use a fresh stack name.")) {
      return;
    }
    this.setState({ loading: true, wsStatus: `Resetting ${selectedItem}...` });
    this._sendStatefulWsCommand({ action: "reset", game: selectedSource, task_id: selectedItem }, 60000)
      .then((data) => {
        const msg = data.message || "Task reset.";
        this.setState({ loading: false, wsStatus: msg, testResult: null });
        this._loadTasksForSelection(selectedBackend, selectedSource, msg);
      })
      .catch((error) => {
        this.setState({ loading: false, wsStatus: error.message || "Reset failed." });
      });
  };

  handleSkipTask = () => {
    const { selectedItem, selectedSource, selectedBackend } = this.state;
    if (selectedBackend !== "python" || !selectedItem) return;
    if (!window.confirm("Skip this stateful task (0 marks) and continue?")) {
      return;
    }
    this.setState({ loading: true, wsStatus: `Skipping ${selectedItem}...` });
    this._sendStatefulWsCommand({ action: "skip", game: selectedSource, task_id: selectedItem }, 60000)
      .then((data) => {
        const msg = data.message || "Task skipped.";
        this.setState({ loading: false, wsStatus: msg, testResult: null, selectedItem: null });
        this._loadTasksForSelection(selectedBackend, selectedSource, msg);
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

    const pyBackend = this.state.backends.find((b) => b.id === "python");
    const pySources = pyBackend?.sources || [];
    const showBackendPicker = this.state.backends.length > 1;
    const showSourcePicker =
      this.state.selectedBackend === "python" &&
      (pySources.length > 1 || (showBackendPicker && pySources.length > 0));

    return (
      <div>
        <h2>Tasks</h2>
        {(showBackendPicker || showSourcePicker) && (
          <div style={{ marginBottom: "1rem", display: "flex", gap: "1rem", flexWrap: "wrap" }}>
            {showBackendPicker && (
              <Dropdown onSelect={this.handleBackendChange}>
                <Dropdown.Toggle variant="secondary" id="dropdown-backend">
                  Backend:{" "}
                  {(this.state.backends.find((b) => b.id === this.state.selectedBackend)?.label) ||
                    this.state.selectedBackend}
                </Dropdown.Toggle>
                <Dropdown.Menu>
                  {this.state.backends.map((b) => (
                    <Dropdown.Item key={b.id} eventKey={b.id}>
                      {b.label || b.id}
                    </Dropdown.Item>
                  ))}
                </Dropdown.Menu>
              </Dropdown>
            )}
            {showSourcePicker && (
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
            )}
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
              <strong>Instruction:</strong>
              <div
                className="task-markdown"
                dangerouslySetInnerHTML={{
                  __html: renderMarkdown(selectedItemDetails.instruction),
                }}
              />
            </div>
            <button onClick={this.handleTestButtonClick} className="btn btn-primary" disabled={loading}>Test</button>
            {this.state.selectedBackend === "python" && (
              <>
                <button onClick={this.handleResetTask} className="btn btn-outline-warning ms-2" disabled={loading}>
                  Reset Task
                </button>
                <button onClick={this.handleSkipTask} className="btn btn-outline-secondary ms-2" disabled={loading}>
                  Skip Task
                </button>
              </>
            )}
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
