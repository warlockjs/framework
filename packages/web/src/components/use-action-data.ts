import { useContext } from "react";
import type { ActionState } from "../server/action-state";
import type { ActionFailureSignal, LoaderShortCircuitSignal } from "../server/settle-page-response";
import { DocumentContext } from "./document-context";

type Awaitable<T> = T | Promise<T>;

/**
 * Everything one action (or a record of actions) returns, failure and redirect
 * signals included. `useActionData` leaves the signals out once `ok` is `true`.
 */
export type ActionData<TAction> = TAction extends (...args: never[]) => Awaitable<infer TResult>
  ? TResult
  : TAction extends Record<string, (...args: never[]) => Awaitable<unknown>>
    ? { [Name in keyof TAction]: ActionData<TAction[Name]> }[keyof TAction]
    : unknown;

/**
 * An `ActionState` whose `data` type follows `ok`. On failure `data` keeps the
 * action's whole return type: at run time it is the failure helper's payload,
 * which has no type of its own.
 */
export type ActionOutcome<TAction> = Omit<ActionState, "ok" | "data"> &
  (
    | {
        ok: true;
        data?: Exclude<ActionData<TAction>, ActionFailureSignal | LoaderShortCircuitSignal>;
      }
    | { ok: false; data?: ActionData<TAction> }
  );

/**
 * The current page's action outcome, or `undefined` before any submit. Reads
 * `actionData` from the document payload, so the no-JS render, a JS swap and a
 * JS failure reply share one source. Pass `name` to see only that named action's state.
 */
export function useActionData<TAction = unknown>(
  name?: string,
): ActionOutcome<TAction> | undefined {
  const state = useContext(DocumentContext)?.payload.actionData as
    | ActionOutcome<TAction>
    | undefined;

  if (!state) return undefined;
  if (name !== undefined && state.action !== name) return undefined;

  return state;
}
