import Link from 'next/link';

const EXAMPLES = ['Cal AI', 'Duolingo', 'Speak', 'Loora'];

export default function Home() {
  return (
    <div className="home">
      <div className="home-top"><Link href="/" className="logo">adscope</Link></div>
      <main className="home-main">
        <h1>See every ad an app is running.</h1>
        <p className="lede">Search an app. Get its live Meta ads, how long each has run, and which creatives it is scaling.</p>
        <form className="hero-form" action="/search" method="get" role="search">
          <label htmlFor="q" className="sr-only">App name or App Store URL</label>
          <input id="q" name="q" type="search" required placeholder="Cal AI, Duolingo, or an App Store link" />
          <button type="submit">Search</button>
        </form>
        <div className="examples">
          <span>Try:</span>
          {EXAMPLES.map((ex) => (
            <Link key={ex} className="chip" href={`/search?q=${encodeURIComponent(ex)}`}>{ex}</Link>
          ))}
        </div>
      </main>
      <footer className="foot">
        <span>Data from the public Meta Ad Library. Spend figures are estimates.</span>
        <span>Updated daily</span>
      </footer>
    </div>
  );
}
