import React, { useState } from "react";
import "./MetadataDisplay.css";
import { FaExternalLinkAlt } from "react-icons/fa";

interface MetadataDisplayProps {
  value: unknown;
  type?: string;
}

export const MetadataDisplay = React.memo(function MetadataDisplay({
  value,
}: MetadataDisplayProps) {
  // Remove top-level expand/collapse, each section will have its own

  if (!value || (typeof value !== "object" && typeof value !== "string")) {
    return null;
  }

  // Handle string values (like description)
  if (typeof value === "string") {
    return (
      <CollapsibleSection
        title="Description"
        defaultExpanded={true}
        content={
          <div className="comp-rp-metadata__field">
            <span className="comp-rp-metadata__field-label">Description</span>
            <span className="comp-rp-metadata__description">{value}</span>
          </div>
        }
      />
    );
  }

  // Type guard: ensure value is an object
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const valueObj = value as Record<string, unknown>;

  // Extract functionMetadata if it exists
  const functionMetadata =
    valueObj.functionMetadata &&
    typeof valueObj.functionMetadata === "object" &&
    valueObj.functionMetadata !== null
      ? (valueObj.functionMetadata as Record<string, unknown>)
      : null;

  // Extract moduleMetadata if it exists
  const moduleMetadata =
    valueObj.moduleMetadata &&
    typeof valueObj.moduleMetadata === "object" &&
    valueObj.moduleMetadata !== null
      ? (valueObj.moduleMetadata as Record<string, unknown>)
      : null;

  // Extract moduleName
  const moduleName =
    typeof valueObj.moduleName === "string" ? valueObj.moduleName : null;

  // Extract description from various possible locations
  const description =
    (typeof valueObj.description === "string" ? valueObj.description : null) ||
    (functionMetadata && typeof functionMetadata.description === "string"
      ? functionMetadata.description
      : null) ||
    (valueObj.metaCommandData &&
    typeof valueObj.metaCommandData === "object" &&
    valueObj.metaCommandData !== null
      ? (valueObj.metaCommandData as Record<string, unknown>).description
      : null) ||
    null;

  // Extract parameters
  const functionMetadataParams = functionMetadata
    ? functionMetadata.parameters
    : null;

  const directParams = valueObj.parameters;

  const parameters =
    (Array.isArray(functionMetadataParams) ? functionMetadataParams : null) ||
    (Array.isArray(directParams) ? directParams : null) ||
    (Array.isArray(value) ? value : null);

  // Extract returnType, returnDescription, example from functionMetadata
  const returnType =
    functionMetadata && typeof functionMetadata.returnType === "string"
      ? functionMetadata.returnType
      : null;
  const returnDescription =
    functionMetadata && typeof functionMetadata.returnDescription === "string"
      ? functionMetadata.returnDescription
      : null;
  const example =
    functionMetadata && typeof functionMetadata.example === "string"
      ? functionMetadata.example
      : null;

  return (
    <div className="comp-rp-metadata__display">
      <div>
        {moduleName && (
          <div className="comp-rp-metadata__field">
            <span className="comp-rp-metadata__module-label">Module</span>
            <div
              onClick={() => {
                if (!moduleMetadata?.doc_url) {
                  window.alert(
                    `No documentation URL found for this module : ${moduleName}`
                  );
                  return;
                }
                window.open(`${moduleMetadata?.doc_url}`, "_blank");
              }}
              className="comp-rp-metadata__module-name"
            >
              {moduleName}
              <FaExternalLinkAlt />
            </div>
          </div>
        )}

        {/* Function Metadata Section */}
        {functionMetadata && (
          <CollapsibleSection
            title="Function Metadata"
            defaultExpanded={true}
            content={
              <div className="comp-rp-metadata__section-card">
                <div className="comp-rp-metadata__section-content">
                  {functionMetadata.description &&
                    typeof functionMetadata.description === "string" && (
                      <div className="comp-rp-metadata__field">
                        <span className="comp-rp-metadata__field-label">
                          Description
                        </span>
                        <span className="comp-rp-metadata__description">
                          {functionMetadata.description}
                        </span>
                      </div>
                    )}

                  {parameters && parameters.length > 0 && (
                    <div className="comp-rp-metadata__field">
                      <span className="comp-rp-metadata__field-label">
                        Parameters
                      </span>
                      <div className="comp-rp-metadata__parameters">
                        {parameters.map(
                          (param: Record<string, unknown>, index: number) => (
                            <ParameterView key={index} param={param} />
                          )
                        )}
                      </div>
                    </div>
                  )}

                  {returnType && (
                    <div className="comp-rp-metadata__field">
                      <span className="comp-rp-metadata__field-label">
                        Return Type
                      </span>
                      <span className="comp-rp-metadata__detail-value">
                        {returnType}
                      </span>
                    </div>
                  )}

                  {returnDescription && (
                    <div className="comp-rp-metadata__field">
                      <span className="comp-rp-metadata__field-label">
                        Return Description
                      </span>
                      <span className="comp-rp-metadata__description">
                        {returnDescription}
                      </span>
                    </div>
                  )}

                  {example && (
                    <div className="comp-rp-metadata__field">
                      <span className="comp-rp-metadata__field-label">
                        Example
                      </span>
                      <div className="comp-rp-metadata__example">
                        {example}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            }
          />
        )}

        {/* Top-level description (if not in functionMetadata or moduleMetadata) */}
        {description &&
          typeof description === "string" &&
          !functionMetadata &&
          !moduleMetadata && (
            <CollapsibleSection
              title="Description"
              defaultExpanded={true}
              content={
                <div className="comp-rp-metadata__field">
                  <span className="comp-rp-metadata__field-label">
                    Description
                  </span>
                  <span className="comp-rp-metadata__description">
                    {description}
                  </span>
                </div>
              }
            />
          )}

        {/* Render other fields recursively */}
        {Object.keys(valueObj).map((key) => {
          if (
            key === "description" ||
            key === "functionMetadata" ||
            key === "moduleMetadata" ||
            key === "moduleName" ||
            key === "parameters" ||
            key === "metaCommandData"
          ) {
            return null;
          }

          const fieldValue = valueObj[key];
          if (
            fieldValue !== null &&
            fieldValue !== undefined &&
            typeof fieldValue === "object"
          ) {
            return (
              <CollapsibleSection
                key={key}
                title={key.charAt(0).toUpperCase() + key.slice(1)}
                defaultExpanded={true}
                content={<MetadataDisplay value={fieldValue} type="nested" />}
              />
            );
          }
          return null;
        })}
      </div>
    </div>
  );
});

function CollapsibleSection({
  title,
  content,
  defaultExpanded = true,
}: {
  title: string;
  content: React.ReactNode;
  defaultExpanded?: boolean;
}) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);

  return (
    <div className="comp-rp-metadata__section-wrapper">
      <div className="comp-rp-metadata__section-header">
        <span className="comp-rp-metadata__section-title">{title}</span>
        <button
          className="comp-rp-metadata__toggle"
          onClick={() => setIsExpanded(!isExpanded)}
        >
          {isExpanded ? "▼" : "▶"}
        </button>
      </div>
      {isExpanded && (
        <div className="comp-rp-metadata__section-content-wrapper">
          {content}
        </div>
      )}
    </div>
  );
}

function ParameterView({ param }: { param: Record<string, unknown> }) {
  if (!param || typeof param !== "object" || param === null) {
    return null;
  }

  const paramName =
    (typeof param.name === "string" ? param.name : null) || "Unknown";
  const dataType =
    (typeof param.dataType === "string" ? param.dataType : null) ||
    (typeof param.type === "string" ? param.type : null) ||
    "any";
  const description =
    typeof param.description === "string" ? param.description : "";
  const formInputType =
    (typeof param.formInputType === "string" ? param.formInputType : null) ||
    (typeof param.inputType === "string" ? param.inputType : null) ||
    "";
  const required = param.required === false ? false : true; // Default to true if not specified
  const children = param.children;

  return (
    <div className="comp-rp-metadata__parameter">
      <div className="comp-rp-metadata__parameter-header">
        <span className="comp-rp-metadata__parameter-name">
          {paramName}
          <span className="comp-rp-metadata__type-badge">{dataType}</span>
          {typeof param.label === "string" && param.label !== paramName && (
            <span className="comp-rp-metadata__parameter-label">
              {" "}
              ({param.label})
            </span>
          )}
        </span>
      </div>

      <div className="comp-rp-metadata__parameter-details">

        {description && (
          <div className="comp-rp-metadata__parameter-detail">
            <span className="comp-rp-metadata__detail-label">Description</span>
            <span className="comp-rp-metadata__detail-value">
              {description}
            </span>
          </div>
        )}

        {formInputType && (
          <div className="comp-rp-metadata__parameter-detail">
            <span className="comp-rp-metadata__detail-label">
              Form Input Type
            </span>
            <span className="comp-rp-metadata__detail-value">
              {formInputType}
            </span>
          </div>
        )}

        <div className="comp-rp-metadata__parameter-detail">
          <span className="comp-rp-metadata__detail-label">Required</span>
          <span
            className={`comp-rp-metadata__required ${
              required ? "required" : "optional"
            }`}
          >
            {String(required)}
          </span>
        </div>
      </div>

      {children && typeof children === "object" && children !== null && (
        <div className="comp-rp-metadata__parameter-children">
          <div className="comp-rp-metadata__children-label">Children:</div>
          <div className="comp-rp-metadata__children-list">
            {Array.isArray(children) ? (
              children.map((child, index) => (
                <ChildItemView
                  key={index}
                  child={child as Record<string, unknown>}
                />
              ))
            ) : (
              <ChildItemView child={children as Record<string, unknown>} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ChildItemView({ child }: { child: Record<string, unknown> }) {
  if (!child || typeof child !== "object" || child === null) {
    return null;
  }

  const name = typeof child.name === "string" ? child.name : null;
  const dataType =
    (typeof child.dataType === "string" ? child.dataType : null) ||
    (typeof child.type === "string" ? child.type : null) ||
    null;
  const description =
    typeof child.description === "string" ? child.description : null;
  const formInputType =
    (typeof child.formInputType === "string" ? child.formInputType : null) ||
    (typeof child.inputType === "string" ? child.inputType : null) ||
    null;
  const required =
    child.required !== undefined ? child.required === true : null;

  return (
    <div className="comp-rp-metadata__child-card">
      {name !== null && (
        <div className="comp-rp-metadata__child-item">
          <span className="comp-rp-metadata__child-key">name:</span>
          <span className="comp-rp-metadata__child-value">{name}</span>
        </div>
      )}
      {dataType !== null && (
        <div className="comp-rp-metadata__child-item">
          <span className="comp-rp-metadata__child-key">dataType:</span>
          <span className="comp-rp-metadata__child-value">{dataType}</span>
        </div>
      )}
      {description !== null && (
        <div className="comp-rp-metadata__child-item">
          <span className="comp-rp-metadata__child-key">description:</span>
          <span className="comp-rp-metadata__child-value">{description}</span>
        </div>
      )}
      {formInputType !== null && (
        <div className="comp-rp-metadata__child-item">
          <span className="comp-rp-metadata__child-key">formInputType:</span>
          <span className="comp-rp-metadata__child-value">
            {formInputType}
          </span>
        </div>
      )}
      {required !== null && (
        <div className="comp-rp-metadata__child-item">
          <span className="comp-rp-metadata__child-key">required:</span>
          <span className="comp-rp-metadata__child-value">
            <span
              className={`comp-rp-metadata__child-required ${
                required ? "required" : "optional"
              }`}
            >
              {String(required)}
            </span>
          </span>
        </div>
      )}
    </div>
  );
}
