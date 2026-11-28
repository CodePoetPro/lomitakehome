import 'reflect-metadata';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { DATABASE_ENTITIES } from './entities/index.js';
import { InitialSchema1732800000000 } from './migrations/1732800000000-InitialSchema.js';

export const DATABASE_MIGRATIONS = [InitialSchema1732800000000];

export function buildDataSourceOptions(databaseUrl: string): DataSourceOptions {
  return {
    type: 'postgres',
    url: databaseUrl,
    entities: DATABASE_ENTITIES,
    migrations: DATABASE_MIGRATIONS,
    synchronize: false,
    logging: false,
  };
}

export function createDataSource(databaseUrl?: string): DataSource {
  const url =
    databaseUrl ??
    process.env.DATABASE_URL ??
    'postgres://lomi:lomi@localhost:5432/lomi';
  return new DataSource(buildDataSourceOptions(url));
}

export default createDataSource();
