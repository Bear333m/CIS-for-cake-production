import {migrate,pool,databasePath} from '../server/db.js';
await migrate();
await pool.end();
console.log('База SQLite готова: '+databasePath);
