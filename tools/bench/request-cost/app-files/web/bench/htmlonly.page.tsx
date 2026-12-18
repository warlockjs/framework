const rows = Array.from({ length: 40 }, (_, index) => index);

export default function BenchPage() {
  return (
    <main>
      <h1>Bench page</h1>
      <ul>
        {rows.map((row) => (
          <li key={row}>Row {row}: some ordinary text that a content page would show.</li>
        ))}
      </ul>
    </main>
  );
}
