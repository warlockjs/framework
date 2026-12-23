import { Model, type ModelId } from "@warlock.js/cascade";
import { expectTypeOf } from "vitest";

declare module "@warlock.js/cascade" {
  interface ModelIdRegistry {
    id: number;
  }
}

declare class User extends Model<{ id: number; name: string }> {}

declare const user: User;

expectTypeOf<ModelId>().toEqualTypeOf<number>();
expectTypeOf(user.id).toEqualTypeOf<number>();
expectTypeOf(user.uuid).toEqualTypeOf<string>();
expectTypeOf(user.generateNextId()).toEqualTypeOf<Promise<number>>();

export async function lookups(): Promise<void> {
  await User.find(1);
  await User.update(1, { name: "Warlock" });
  await User.restore(1);

  // @ts-expect-error a string is not a model id here
  await User.find("a1");
  // @ts-expect-error a string is not a model id here
  await User.update("a1", {});
  // @ts-expect-error a string is not a model id here
  await User.restore("a1");
}
