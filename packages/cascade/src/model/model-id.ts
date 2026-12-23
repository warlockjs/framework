/**
 * The app-wide type of a model id. Empty by default; an app whose ids are all of
 * one type declares it here through module augmentation, in any TypeScript
 * module its program includes:
 *
 * @example
 * ```typescript
 * declare module "@warlock.js/cascade" {
 *   interface ModelIdRegistry {
 *     id: string; // or number
 *   }
 * }
 * ```
 */
export interface ModelIdRegistry {}

/**
 * The type of `model.id` and of the ids the model's static methods accept:
 * `ModelIdRegistry["id"]` when the app declares it, `number | string` otherwise.
 * Types only; it changes nothing at runtime.
 */
export type ModelId = ModelIdRegistry extends { id: infer Id } ? Id : number | string;
