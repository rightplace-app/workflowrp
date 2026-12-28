/**
 * Atoms - Central state management for RobinPath
 *
 * This file re-exports all atoms from the atoms/ directory for backward compatibility.
 * The atoms are now organized into separate files by category:
 *
 * - atoms/ast.ts        - AST-related atoms
 * - atoms/selection.ts  - Node selection atoms
 * - atoms/tabs.ts       - Tab management atoms
 * - atoms/settings.ts   - Settings and preferences
 * - atoms/execution.ts  - Run state and dev tools
 * - atoms/navigation.ts - Breadcrumb and zoom/pan
 * - atoms/ui.ts         - UI state (hover, node map)
 * - atoms/callbacks.ts  - Event handler callbacks
 * - atoms/contextMenu.ts - Context menu state
 * - atoms/clipboard.ts  - Node clipboard and recent nodes
 * - atoms/theme.ts      - Theme presets and customization
 */

export * from "./atoms/index";
