// The page entry. `defineApplet` builds `ctx` and wraps the Confirm and Toast providers.
import { createElement } from "react";
import { defineApplet } from "@rightplace/applet-sdk/v2";
import App from "./App.js";
import "./workflow.css";

export const { mount } = defineApplet({
  id: "@rightplace/workflow",
  bundleId: "rightplace.workflow",
  methods: [], // applet.json and the Rust module in backend/
  entities: [],
  events: [],
  resourceTypes: ["rightplace.workflow.collection"],
  render: ({ ctx, tabPath }) =>
    tabPath === "settings" || tabPath === "agent" || tabPath === "automate" ? null : createElement(App, { ctx, address: tabPath }),
});
