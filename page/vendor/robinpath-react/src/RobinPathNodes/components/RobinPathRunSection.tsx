import React from 'react';
import { useRobinPathRun } from '../hooks/useRobinPathRun';

interface RobinPathRunSectionProps {
  script: string;
}

export function RobinPathRunSection({ script }: RobinPathRunSectionProps) {
  const {
    handleRun,
    isRunning,
    runResult,
    runError,
    runLogs
  } = useRobinPathRun(script);

  return (
    <div className="comp-rp-run__view">
      <div className="comp-rp-run__section">
        <div className="comp-rp-run__header">
          <label className="comp-rp-run__label">Run Result</label>
          <button
            onClick={handleRun}
            disabled={isRunning}
            className="comp-rp-run__button"
          >
            {isRunning ? 'Running...' : 'Run Script'}
          </button>
        </div>
        <div className="comp-rp-run__output-container full-height">
          <div className="comp-rp-run__output-content">
            {runError && (
              <div className="comp-rp-run__error">
                <strong>Execution Error:</strong> {runError}
              </div>
            )}
            {runLogs.length > 0 && (
              <div className="comp-rp-run__log-container">
                <div className="comp-rp-run__log-label">Output:</div>
                <div className="comp-rp-run__log-box">
                  {runLogs.map((log, index) => (
                    <div key={index} className="comp-rp-run__log-item">
                      {log.message}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {runResult !== null && !runError && (
              <div className="comp-rp-run__result-container">
                <div className="comp-rp-run__result-label">Result:</div>
                <pre className="comp-rp-run__result-pre">
                  {typeof runResult === 'object' ? JSON.stringify(runResult, null, 2) : String(runResult)}
                </pre>
              </div>
            )}
            {!runResult && !runError && runLogs.length === 0 && !isRunning && (
              <div className="comp-rp-run__empty-text">
                Click "Run Script" to execute the script and see the result here.
              </div>
            )}
            {isRunning && (
              <div className="comp-rp-run__loading-text">
                Running script...
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
