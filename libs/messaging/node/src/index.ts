import { Kafka, logLevel, type Consumer, type Producer } from "kafkajs";

export interface KafkaRuntimeConfig {
  enabled: boolean;
  clientId: string;
  brokers: string[];
  ssl: boolean;
  saslUsername?: string;
  saslPassword?: string;
}

export interface KafkaLogger {
  info?: (obj: Record<string, unknown>, msg: string) => void;
  warn?: (obj: Record<string, unknown>, msg: string) => void;
  error?: (obj: Record<string, unknown>, msg: string) => void;
}

export interface KafkaConsumerMessage {
  topic: string;
  partition: number;
  offset: string;
  key: string | null;
  headers: Record<string, string>;
  value: unknown;
  rawValue: string;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) {
    return fallback;
  }
  return value.toLowerCase() === "true";
}

function parseBrokerList(value: string | undefined): string[] {
  if (!value) {
    return [];
  }
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function loadKafkaRuntimeConfig(serviceName: string): KafkaRuntimeConfig {
  return {
    enabled: parseBoolean(process.env.NEUROFLOW_KAFKA_ENABLED, false),
    clientId: process.env.NEUROFLOW_KAFKA_CLIENT_ID ?? serviceName,
    brokers: parseBrokerList(process.env.NEUROFLOW_KAFKA_BROKERS),
    ssl: parseBoolean(process.env.NEUROFLOW_KAFKA_SSL, false),
    saslUsername: process.env.NEUROFLOW_KAFKA_SASL_USERNAME,
    saslPassword: process.env.NEUROFLOW_KAFKA_SASL_PASSWORD,
  };
}

function createKafkaClient(config: KafkaRuntimeConfig): Kafka {
  return new Kafka({
    clientId: config.clientId,
    brokers: config.brokers,
    ssl: config.ssl,
    sasl:
      config.saslUsername && config.saslPassword
        ? {
            mechanism: "plain",
            username: config.saslUsername,
            password: config.saslPassword,
          }
        : undefined,
    logLevel: logLevel.NOTHING,
  });
}

function decodeHeaderValue(
  value: Buffer | string | Array<Buffer | string> | undefined,
): string {
  if (!value) {
    return "";
  }
  if (Array.isArray(value)) {
    return value.map((item) => decodeHeaderValue(item)).join(",");
  }
  if (typeof value === "string") {
    return value;
  }
  return value.toString("utf-8");
}

function parseJsonValue(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export class KafkaPublisher {
  private readonly config: KafkaRuntimeConfig;
  private producer: Producer | null = null;

  constructor(config: KafkaRuntimeConfig) {
    this.config = config;
  }

  isEnabled(): boolean {
    return this.config.enabled;
  }

  async start(log?: KafkaLogger): Promise<void> {
    if (!this.config.enabled || this.producer) {
      return;
    }
    if (this.config.brokers.length === 0) {
      throw new Error("Kafka is enabled but NEUROFLOW_KAFKA_BROKERS is empty");
    }
    const kafka = createKafkaClient(this.config);
    this.producer = kafka.producer({ allowAutoTopicCreation: true });
    await this.producer.connect();
    log?.info?.(
      {
        clientId: this.config.clientId,
        brokers: this.config.brokers,
      },
      "kafka producer connected",
    );
  }

  async stop(log?: KafkaLogger): Promise<void> {
    if (!this.producer) {
      return;
    }
    await this.producer.disconnect();
    this.producer = null;
    log?.info?.({}, "kafka producer disconnected");
  }

  async publish(input: {
    topic: string;
    key?: string;
    value: unknown;
    headers?: Record<string, string>;
  }): Promise<void> {
    if (!this.config.enabled) {
      return;
    }
    if (!this.producer) {
      throw new Error("kafka producer is not connected");
    }
    await this.producer.send({
      topic: input.topic,
      messages: [
        {
          key: input.key,
          value: JSON.stringify(input.value),
          headers: input.headers,
        },
      ],
    });
  }
}

export class KafkaConsumerRunner {
  private readonly config: KafkaRuntimeConfig;
  private readonly groupId: string;
  private readonly topics: string[];
  private readonly fromBeginning: boolean;
  private readonly handler: (message: KafkaConsumerMessage) => Promise<void>;
  private consumer: Consumer | null = null;

  constructor(input: {
    config: KafkaRuntimeConfig;
    groupId: string;
    topics: string[];
    fromBeginning?: boolean;
    handler: (message: KafkaConsumerMessage) => Promise<void>;
  }) {
    this.config = input.config;
    this.groupId = input.groupId;
    this.topics = input.topics;
    this.fromBeginning = Boolean(input.fromBeginning);
    this.handler = input.handler;
  }

  isEnabled(): boolean {
    return this.config.enabled;
  }

  async start(log?: KafkaLogger): Promise<void> {
    if (!this.config.enabled || this.consumer) {
      return;
    }
    if (this.config.brokers.length === 0) {
      throw new Error("Kafka is enabled but NEUROFLOW_KAFKA_BROKERS is empty");
    }

    const kafka = createKafkaClient(this.config);
    this.consumer = kafka.consumer({
      groupId: this.groupId,
      allowAutoTopicCreation: true,
    });

    await this.consumer.connect();
    for (const topic of this.topics) {
      await this.consumer.subscribe({ topic, fromBeginning: this.fromBeginning });
    }

    await this.consumer.run({
      eachMessage: async ({ topic, partition, message }) => {
        const rawValue = message.value?.toString("utf-8") ?? "";
        const headers = Object.fromEntries(
          Object.entries(message.headers ?? {}).map(([key, value]) => [
            key,
            decodeHeaderValue(value),
          ]),
        );
        await this.handler({
          topic,
          partition,
          offset: message.offset,
          key: message.key?.toString("utf-8") ?? null,
          headers,
          rawValue,
          value: parseJsonValue(rawValue),
        });
      },
    });

    log?.info?.(
      {
        groupId: this.groupId,
        topics: this.topics,
      },
      "kafka consumer started",
    );
  }

  async stop(log?: KafkaLogger): Promise<void> {
    if (!this.consumer) {
      return;
    }
    await this.consumer.disconnect();
    this.consumer = null;
    log?.info?.(
      {
        groupId: this.groupId,
      },
      "kafka consumer stopped",
    );
  }
}
