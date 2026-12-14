import { useEffect, useRef, useState } from "react";
import { Hydrate } from "../hydrate";

function Counter({ id, label = id }: { id: string; label?: string }) {
  const [count, setCount] = useState(0);
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    ref.current?.setAttribute("data-hydrated", "true");
  }, []);

  return (
    <button id={id} ref={ref} onClick={() => setCount((value) => value + 1)}>
      {label} {count}
    </button>
  );
}

const sections = (
  <>
    <Hydrate when="visible" style={{ marginTop: 3000 }}>
      <Counter id="visible" />
    </Hydrate>
    <Hydrate when="idle">
      <Counter id="idle" />
    </Hydrate>
    <Hydrate when="idle">
      <Counter id="click" />
    </Hydrate>
    <Hydrate when="idle">
      <Counter id="keyboard" />
    </Hydrate>
    <Hydrate when="idle">
      <Hydrate when="idle">
        <Counter id="nested" />
      </Hydrate>
    </Hydrate>
  </>
);

export function SelectiveHydrationDocument() {
  return (
    <html>
      <head />
      <body>
        <SelectiveHydrationFixture />
      </body>
    </html>
  );
}

function SelectiveHydrationFixture() {
  const [label, setLabel] = useState("initial");
  const [showExtra, setShowExtra] = useState(false);

  return (
    <main>
      <Counter id="outside" />
      <button id="update" onClick={() => setLabel("updated")}>
        Update section
      </button>
      <button id="add" onClick={() => setShowExtra(true)}>
        Add section
      </button>
      {sections}
      <Hydrate when="idle">
        <Counter id="updates" label={label} />
      </Hydrate>
      {showExtra && (
        <Hydrate when="idle">
          <Counter id="mounted" />
        </Hydrate>
      )}
    </main>
  );
}
