/** The page shell: wordmark, freshness label, the ruled frame, the tables region and the attribution. */
export function App() {
  return (
    <div className="frame">
      <header className="masthead">
        <h1 className="wordmark">
          <span className="wordmark-sol">SOL</span>arSystem
        </h1>
        {/* Task 9 fills this from meta.json. */}
        <span className="freshness" aria-live="polite">
          Loading
        </span>
      </header>
      <main className="tables" aria-label="Tables"></main>
      <footer className="colophon">
        <a className="colophon-link" href="?how=">
          How it works
        </a>
        <span className="attribution">Data by CoinGecko API</span>
      </footer>
    </div>
  );
}
