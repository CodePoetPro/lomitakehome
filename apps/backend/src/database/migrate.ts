import 'reflect-metadata';
import { createDataSource } from './data-source.js';

async function runMigrations(): Promise<void> {
  const dataSource = createDataSource();
  await dataSource.initialize();
  try {
    const executed = await dataSource.runMigrations({ transaction: 'all' });
    console.log(
      `[migrate] Applied ${executed.length} migration(s): ${
        executed.map((m) => m.name).join(', ') || 'none (up to date)'
      }`,
    );
  } finally {
    await dataSource.destroy();
  }
}

runMigrations().catch((err) => {
  console.error('[migrate] Failed:', err);
  process.exit(1);
});
