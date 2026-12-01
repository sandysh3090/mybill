import path from "node:path";
import { createApp } from "./http.mjs";
import { openDatabase } from "./db.mjs";

const db = openDatabase(process.env.MYBILL_DB || path.resolve("data/mybill.db"));
const app = createApp(db);
const port = Number(process.env.PORT || 8787);
app.listen(port, () => {
  console.log(`MyBill API http://localhost:${port}`);
});
