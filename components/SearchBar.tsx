export function SearchBar({ defaultValue = '' }: { defaultValue?: string }) {
  return (
    <form action="/search" method="get" role="search">
      <label htmlFor="q2" className="sr-only">Search apps</label>
      <input id="q2" name="q" type="search" defaultValue={defaultValue} placeholder="Search another app" />
    </form>
  );
}
