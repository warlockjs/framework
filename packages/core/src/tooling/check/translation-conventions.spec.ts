import { describe, expect, it } from "vitest";
import { translationProblems } from "./translation-conventions";

describe("translationProblems (WL9104)", () => {
  it("reports a computed key in a client file with its position", () => {
    const problems = translationProblems(
      "src/web/orders/page.tsx",
      "export default function Page({ status }) {\n  return <p>{trans(status)}</p>;\n}\n",
    );

    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({
      code: "WL9104",
      file: "src/web/orders/page.tsx",
      line: 2,
      severity: "warning",
    });
    expect(problems[0]?.message).toContain("config.translations");
    expect(problems[0]?.message).toContain("src/web/orders/page.tsx:2");
    expect(problems[0]?.message).toContain("`status`");
  });

  it("is silent for literal and static-prefix keys", () => {
    expect(
      translationProblems(
        "src/web/orders/page.tsx",
        'export default () => <p>{trans("orders.title")} {trans(`statuses.${s}`)}</p>;',
      ),
    ).toEqual([]);
  });

  it("is silent outside src/web and for setup files", () => {
    expect(translationProblems("src/app/orders/service.ts", "trans(key);")).toEqual([]);
    expect(translationProblems("src/web/orders/page.setup.ts", "trans(key);")).toEqual([]);
  });

  it("is silent for a local t that is not a translator", () => {
    expect(
      translationProblems(
        "src/web/globe/ease.ts",
        "export const ease = (p) => { const t = (x) => x * x; return t(p); };\nexport const f = (a) => a.map((t) => t(1));",
      ),
    ).toEqual([]);
  });

  it("still reports a computed key on a t bound from useTrans()", () => {
    const problems = translationProblems(
      "src/web/orders/page.tsx",
      "export default function Page({ key }) {\n  const t = useTrans();\n  return <p>{t(key)}</p>;\n}\n",
    );

    expect(problems).toHaveLength(1);
    expect(problems[0]?.message).toContain("`key`");
  });
});
