/**
 * Accessors for `emit "eventName" ...args` statements.
 *
 * Same `event`/`eventName` divergence as OnBlock. Kept as a separate
 * module rather than aliasing onBlock so consumers can import a name
 * that reads like the AST it touches.
 */
import { getEvent as getOnEvent, setEvent as setOnEvent } from "./onBlock";

export const getEvent = getOnEvent;
export const setEvent = setOnEvent;
