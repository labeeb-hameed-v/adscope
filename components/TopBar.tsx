import Link from 'next/link';
import { SearchBar } from './SearchBar';

export function TopBar({ query }: { query?: string }) {
  return (
    <header className="topbar">
      <Link href="/" className="logo">adscope</Link>
      <SearchBar defaultValue={query} />
    </header>
  );
}
