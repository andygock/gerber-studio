import Link from 'next/link';
import styles from './page.module.css';

export default function Home() {
  return (
    <main className={styles.workspace}>
      <header className={styles.header}>
        <Link className={styles.brand} href="/">
          Gerber Studio
        </Link>
        <span className={styles.badge}>Foundation · M00</span>
      </header>
      <section className={styles.introduction} aria-labelledby="workspace-title">
        <p className={styles.eyebrow}>PCB artwork, with physical precision</p>
        <h1 id="workspace-title">A clear view of every layer.</h1>
        <p className={styles.description}>
          An independent reference workflow comes first. Import, aligned preview and SVG / DXF
          conversion arrive in the next milestone.
        </p>
      </section>
      <section className={styles.canvas} aria-label="Workspace status">
        <div className={styles.crosshair} aria-hidden="true" />
        <h2>Your workspace is taking shape</h2>
        <p>Gerber import and conversion are not available in this foundation build.</p>
      </section>
      <footer className={styles.footer}>
        <span>Local-first by design</span>
        <span>Shared coordinates · millimetres</span>
      </footer>
    </main>
  );
}
