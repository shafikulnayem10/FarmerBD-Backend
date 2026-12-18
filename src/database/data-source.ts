import { DataSource } from 'typeorm';
import { buildDataSourceOptions, loadDotEnv } from './db-options.js';

// Used by the TypeORM CLI from compiled output:
//   npm run build && npx typeorm migration:generate -d dist/database/data-source.js src/database/migrations/Name
loadDotEnv();

const dataSource = new DataSource(buildDataSourceOptions(process.env, { forMigration: true }));
export default dataSource;
