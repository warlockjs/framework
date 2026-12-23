import { Model, type ModelId } from "@warlock.js/cascade";
import { expectTypeOf } from "vitest";

declare module "@warlock.js/cascade" {
  interface ModelIdRegistry {
    id: string;
  }
}

declare class User extends Model<{ id: string; name: string }> {}

declare const user: User;

expectTypeOf<ModelId>().toEqualTypeOf<string>();
expectTypeOf(user.id).toEqualTypeOf<string>();
expectTypeOf(user.uuid).toEqualTypeOf<string>();
expectTypeOf(user.generateNextId()).toEqualTypeOf<Promise<string>>();

export async function lookups(): Promise<void> {
  await User.find("a1");
  await User.update("a1", { name: "Warlock" });
  await User.restore("a1");

  // @ts-expect-error a number is not a model id here
  await User.find(1);
  // @ts-expect-error a number is not a model id here
  await User.update(1, {});
  // @ts-expect-error a number is not a model id here
  await User.restore(1);
}
