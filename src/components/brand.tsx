import Link from "next/link";

export function Brand() {
  return (
    <Link className="brand" href="/" aria-label="RepoReady home">
      <svg aria-hidden="true" viewBox="776 605 496 541" width="34" height="37">
        <image href="/repoready.png" width="2048" height="2048" />
      </svg>
      <svg className="brand-name" aria-hidden="true" viewBox="465 1218 1123 225" width="120" height="24">
        <image href="/repoready.png" width="2048" height="2048" />
      </svg>
    </Link>
  );
}
