import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { json, raw } from "express";
import { AppModule } from "./app.module.js";
import { ProblemFilter } from "./common/problem.js";
import { config } from "./config.js";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.useGlobalFilters(new ProblemFilter());
  // Nest adds no parser of its own once it sees one of these, so both are here.
  app.use("/v1/imports", json({ limit: "5mb" })); // a spreadsheet
  app.use("/v1/verification", json({ limit: "5mb" })); // a scanned document
  app.use("/v1/listings", json({ limit: "5mb" })); // proof for a claim
  app.use(["/v1/threads", "/v1/me/threads"], json({ limit: "5mb" })); // a file with a message
  app.use("/v1/files", json({ limit: "5mb" })); // a file with a work, artist or contact
  app.use("/v1/webhooks", raw({ type: () => true, limit: "1mb" })); // signed over the bytes as sent
  app.use(json()); // 100 kB
  app.enableShutdownHooks();
  await app.listen(config.port, "0.0.0.0");
}

void bootstrap();
