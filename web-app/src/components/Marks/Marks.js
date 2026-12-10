import React, { Component } from "react";
import Table from "react-bootstrap/Table";
import Button from "react-bootstrap/Button";
import Dropdown from "react-bootstrap/Dropdown";
import Aws from "../../lib/Aws";
import { wsUrl, statefulGameId } from "../../Constant";

const BACKEND_STORAGE_KEY = "aws-warrior:backend";
const SOURCE_STORAGE_KEY = "aws-warrior:python-source";

class Marks extends Component {
  constructor(props) {
    super(props);
    this.loadingMarks = false;
    this.state = {
      testResults: [],
      theLastFailedTest: null,
      error: "",
      loading: true,
      resetting: false,
      resetMessage: "",
      enabledBackends: null,
      backends: [],
      selectedBackend:
        localStorage.getItem(BACKEND_STORAGE_KEY) || (wsUrl ? "python" : "csharp"),
      selectedSource:
        localStorage.getItem(SOURCE_STORAGE_KEY) || statefulGameId || "sample",
    };
  }
  componentDidMount() {
    this.loadMarks();
    this.loadGraderOptions();
  }

  loadGraderOptions = () => {
    const shouldCheck = this.props.checkGraderOptions ?? Boolean(wsUrl);
    if (!shouldCheck) return;
    const key = localStorage.getItem("api_key");
    if (!key) return;
    const optionsUrl = new Aws().getApiUrl("grader-options");
    if (!optionsUrl) return;
    fetch(optionsUrl, {
      headers: { "x-api-key": key },
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.backends)) {
          const enabledBackends = data.backends.map((b) => b.id);
          const selectedBackend = enabledBackends.includes(this.state.selectedBackend)
            ? this.state.selectedBackend
            : (data.defaultBackend && enabledBackends.includes(data.defaultBackend)
                ? data.defaultBackend
                : enabledBackends[0] || this.state.selectedBackend);
          const pyBackend = data.backends.find((b) => b.id === "python");
          const sources = Array.isArray(pyBackend?.sources) ? pyBackend.sources : [];
          const selectedSource = sources.some((s) => s.id === this.state.selectedSource)
            ? this.state.selectedSource
            : (data.defaultSource && sources.some((s) => s.id === data.defaultSource)
                ? data.defaultSource
                : sources[0]?.id || this.state.selectedSource);
          if (enabledBackends.length > 0) {
            localStorage.setItem(BACKEND_STORAGE_KEY, selectedBackend);
          }
          if (selectedSource) {
            localStorage.setItem(SOURCE_STORAGE_KEY, selectedSource);
          }
          this.setState({
            enabledBackends,
            backends: data.backends,
            selectedBackend,
            selectedSource,
          });
        }
      })
      .catch(() => {
        // Keep default buttons visible if grader-options is unavailable.
      });
  };

  handleBackendChange = (backendId) => {
    if (!backendId) return;
    const chosen = this.state.backends.find((b) => b.id === backendId);
    const sources =
      chosen?.id === "python" && Array.isArray(chosen.sources) ? chosen.sources : [];
    const nextSource = sources.some((s) => s.id === this.state.selectedSource)
      ? this.state.selectedSource
      : (sources[0]?.id || this.state.selectedSource);
    localStorage.setItem(BACKEND_STORAGE_KEY, backendId);
    if (nextSource) {
      localStorage.setItem(SOURCE_STORAGE_KEY, nextSource);
    }
    this.setState({ selectedBackend: backendId, selectedSource: nextSource });
  };

  handleSourceChange = (sourceId) => {
    if (!sourceId) return;
    localStorage.setItem(SOURCE_STORAGE_KEY, sourceId);
    this.setState({ selectedSource: sourceId });
  };

  _matchesSelectedMode = (testName) => {
    const name = String(testName || "");
    if (this.state.selectedBackend === "python") {
      return name.startsWith(`stateful:${this.state.selectedSource}:`);
    }
    if (this.state.selectedBackend === "csharp") {
      return !name.startsWith("stateful:");
    }
    return true;
  };

  loadMarks = () => {
    if (this.loadingMarks || this.state.resetting) return;
    this.loadingMarks = true;
    this.setState({ loading: true, error: "", resetMessage: "" });
    const aws = new Aws();
    const urlWithQueryParams = aws.getApiUrl("getpassedtest");
    if (!urlWithQueryParams) {
      this.loadingMarks = false;
      this.setState({ loading: false });
      return;
    }

    const passed = fetch(urlWithQueryParams, {
      headers: {
        "x-api-key": localStorage.getItem("api_key")
      }
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error("Unable to load marks.");
        }
        return response.json();
      })
      .then((data) => {
        if (!Array.isArray(data)) {
          throw new Error("Unable to load marks.");
        }
        this.setState({ testResults: data }); // Save the data in the component's state
      })
      .catch((error) => {
        // Handle any errors that occur during the request
        console.error(error);
        this.setState({ error: "Unable to load marks. Please try again." });
      });

    const urlWithQueryParams2 = aws.getApiUrl("getthelastfailedtest");

    const failed = fetch(urlWithQueryParams2, {
      headers: {
        "x-api-key": localStorage.getItem("api_key")
      }
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error("Unable to load the last failed test.");
        }
        return response.json();
      })
      .then((data) => {
        // Handle the response data here
        console.log(data);
        this.setState({
          theLastFailedTest: data && !Array.isArray(data) ? data : null,
        });
      })
      .catch((error) => {
        // Handle any errors that occur during the request
        console.error(error);
        this.setState({ error: "Unable to load the last failed test. Please try again." });
      });
    Promise.all([passed, failed]).then(() => {
      this.loadingMarks = false;
      this.setState({ loading: false });
    });
  };

  resetMarks = async () => {
    if (this.state.loading || this.state.resetting) return;
    const url = new Aws().getApiUrl("resetmarks");
    if (!url) return;
    const key = localStorage.getItem("api_key");
    if (!window.confirm(
      "Permanently reset all of your marks and failed-test history? " +
      "Your API key and AWS account link will be kept. " +
      "Close game tabs and wait for any grading to finish before continuing."
    )) return;
    this.setState({ resetting: true, error: "", resetMessage: "" });
    try {
      const response = await fetch(url, { method: "POST", headers: { "x-api-key": key } });
      if (!response.ok || (await response.json())?.isSuccess !== true) throw new Error("Reset failed.");
      if (localStorage.getItem("api_key") !== key) throw new Error("Key changed.");
      let owner;
      try {
        const digest = await window.crypto?.subtle?.digest("SHA-256", new TextEncoder().encode(key));
        if (digest) owner = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
      } catch {
        // Keep reset compatible with browsers without Web Crypto.
      }
      if (localStorage.getItem("api_key") !== key) throw new Error("Key changed.");
      localStorage.removeItem("filter");
      sessionStorage.removeItem("aws-warrior:v2:quest");
      const stamp = Date.now().toString();
      localStorage.setItem("aws-warrior:marks-reset", owner ? JSON.stringify({ owner, stamp }) : stamp);
      this.setState({
        testResults: [],
        theLastFailedTest: null,
        resetMessage: "Your marks and failed-test history have been reset.",
      });
    } catch {
      this.setState({ error: "Unable to finish resetting marks. Some records may already be removed. Check your API key and retry." });
    } finally {
      this.setState({ resetting: false });
    }
  };

  handleButtonClick = (event) => {
    event.preventDefault();
    window.open("game.html", "_blank");
  };

  render() {
    const {
      testResults,
      theLastFailedTest,
      enabledBackends,
      backends,
      selectedBackend,
      selectedSource,
    } = this.state;
    const showClassic = enabledBackends === null || enabledBackends.includes("csharp");
    const showV2 = enabledBackends === null || enabledBackends.length > 0;
    const pyBackend = backends.find((b) => b.id === "python");
    const pySources = Array.isArray(pyBackend?.sources) ? pyBackend.sources : [];
    const showBackendPicker = backends.length > 1;
    const showSourcePicker =
      selectedBackend === "python" &&
      (pySources.length > 1 || (showBackendPicker && pySources.length > 0));
    const displayedResults =
      backends.length > 0
        ? testResults.filter((result) => this._matchesSelectedMode(result.test))
        : testResults;
    const totalMarks = displayedResults.reduce(
      (sum, result) => sum + (Number(result.mark) || 0),
      0
    );

    return (
      <div>
        <h2>Your Marks</h2>
        {this.state.error && <p role="alert">{this.state.error}</p>}
        {this.state.resetMessage && <p role="status">{this.state.resetMessage}</p>}
        {(showBackendPicker || showSourcePicker) && (
          <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
            {showBackendPicker && (
              <Dropdown onSelect={this.handleBackendChange}>
                <Dropdown.Toggle variant="secondary" id="marks-dropdown-backend">
                  Grader Backend:{" "}
                  {backends.find((b) => b.id === selectedBackend)?.label || selectedBackend}
                </Dropdown.Toggle>
                <Dropdown.Menu>
                  {backends.map((b) => (
                    <Dropdown.Item key={b.id} eventKey={b.id} active={b.id === selectedBackend}>
                      {b.label || b.id}
                    </Dropdown.Item>
                  ))}
                </Dropdown.Menu>
              </Dropdown>
            )}
            {showSourcePicker && (
              <Dropdown onSelect={this.handleSourceChange}>
                <Dropdown.Toggle variant="info" id="marks-dropdown-source">
                  Stateful Lab Pack:{" "}
                  {pySources.find((s) => s.id === selectedSource)?.label || selectedSource}
                </Dropdown.Toggle>
                <Dropdown.Menu>
                  {pySources.map((s) => (
                    <Dropdown.Item key={s.id} eventKey={s.id} active={s.id === selectedSource}>
                      {s.label || s.id}
                    </Dropdown.Item>
                  ))}
                </Dropdown.Menu>
              </Dropdown>
            )}
          </div>
        )}
        {process.env.REACT_APP_EXAM_MODE === "true" ? (
          <a className="btn btn-primary" href="/playground">
            Go to Tasks
          </a>
        ) : (
          <>
            {showClassic && (
              <Button variant="outline-primary" onClick={this.handleButtonClick}>
                Play Classic
              </Button>
            )}
            {showV2 && (
              <a
                className={showClassic ? "btn btn-primary ms-2" : "btn btn-primary"}
                href="game-v2.html"
                target="_blank"
                rel="noopener noreferrer"
              >
                Play AWS Warrior V2
              </a>
            )}
          </>
        )}
        <Button variant="outline-secondary" className="ms-2" onClick={this.loadMarks}
          disabled={this.state.loading || this.state.resetting}>
          {this.state.loading ? "Loading marks..." : "Refresh marks"}
        </Button>
        <Button variant="outline-danger" className="ms-2" onClick={this.resetMarks}
          disabled={this.state.loading || this.state.resetting}>
          {this.state.resetting ? "Resetting marks..." : "Reset my marks"}
        </Button>
        {theLastFailedTest && (
          <>
            <h3>The Last Failed Test</h3>
            <p>
              Name: {theLastFailedTest.test} ({theLastFailedTest.time})
            </p>
            <p>
              <a href={theLastFailedTest.logUrl} target="_blank" rel="noreferrer">
                Test Log
              </a>
            </p>
          </>
        )}
        <h3>
          The Passed Test ({displayedResults.length} &middot; Total Marks: {totalMarks})
        </h3>
        <Table striped bordered hover>
          <thead>
            <tr>
              <th>Test</th>
              <th>Mark</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>
            {displayedResults.map((result, index) => (
              <tr key={index}>
                <td>{result.test}</td>
                <td>{result.mark}</td>
                <td>{result.time}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    );
  }
}

export default Marks;
