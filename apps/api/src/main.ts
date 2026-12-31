import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { json } from "express";
import { AppModule } from "./app.module.js";
import { ProblemFilter } from "./common/problem.js";
import { config } from "./config.js";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.useGlobalFilters(new ProblemFilter());
  // Nest adds no parser of its own once it sees one of these, so both are here.
  app.use("/v1/imports", json({ limit: "5mb" })); // a spreadsheet
  app.use(json()); // 100 kB
  app.enableShutdownHooks();
  await app.listen(config.port, "0.0.0.0");
}

void bootstrap();
