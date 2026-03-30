import { initNodeObservability, shutdownNodeObservability } from "@neuroflow/observability";

async function main(): Promise<void> {
  const configModule = await import("./config");
  const config = configModule.loadConfig();
  await initNodeObservability({ serviceName: config.serviceName });

  const appModule = await import("./app");
  const app = await appModule.buildApp(config);
  app.addHook("onClose", async () => {
    await shutdownNodeObservability();
  });
  await app.listen({ host: config.host, port: config.port });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
