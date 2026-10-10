import styles from './page.module.css';

export default function Home() {
  return (
    <main className={styles.workspace}>
      <header className={styles.header}>
        <h1>Gerber Studio</h1>
      </header>
      <p className={styles.status}>
        Gerber import, preview and SVG/DXF export are not implemented.
      </p>
    </main>
  );
}
