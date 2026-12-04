import Link from 'next/link';

// Previous / next links for a paged list. href(page) builds the link for a page number.
export default function Pager({ page, pages, href }) {
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <span>Page {page} of {pages}</span>
      <div className="actions">
        {page > 1 && <Link className="btn ghost small" href={href(page - 1)}>Previous</Link>}
        {page < pages && <Link className="btn ghost small" href={href(page + 1)}>Next</Link>}
      </div>
    </div>
  );
}
