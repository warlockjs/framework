import { describe, expectTypeOf, it } from "vitest";
import type { Model } from "./model";
import type { ModelId } from "./model-id";

/**
 * The types with no `ModelIdRegistry` augmentation. The assertions are enforced
 * by `tsc` and are inert at runtime. An augmentation is global to a program, so
 * the string and number cases live in `__tests__/types/`, one program each.
 */
describe("ModelId without augmentation", () => {
  it("is number | string", () => {
    expectTypeOf<ModelId>().toEqualTypeOf<number | string>();
    expectTypeOf<Model["id"]>().toEqualTypeOf<number | string>();
    expectTypeOf<Awaited<ReturnType<Model["generateNextId"]>>>().toEqualTypeOf<number | string>();
    expectTypeOf<Parameters<typeof Model.find>[0]>().toEqualTypeOf<number | string>();
    expectTypeOf<Parameters<typeof Model.update>[0]>().toEqualTypeOf<number | string>();
    expectTypeOf<Parameters<typeof Model.restore>[0]>().toEqualTypeOf<number | string>();
  });
});
