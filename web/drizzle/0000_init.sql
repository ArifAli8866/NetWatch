CREATE TABLE "actions" (
	"id" serial PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"target" text,
	"params" jsonb,
	"status" text DEFAULT 'pending' NOT NULL,
	"result" jsonb,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "alerts" (
	"id" serial PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"severity" text DEFAULT 'medium' NOT NULL,
	"src_ip" text,
	"src_mac" text,
	"target" text,
	"message" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"emailed" boolean DEFAULT false NOT NULL,
	"ts" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bandwidth_samples" (
	"id" serial PRIMARY KEY NOT NULL,
	"device_id" integer,
	"iface" text,
	"ts" timestamp with time zone DEFAULT now() NOT NULL,
	"bytes_in" bigint DEFAULT 0 NOT NULL,
	"bytes_out" bigint DEFAULT 0 NOT NULL,
	"interval_s" real DEFAULT 5 NOT NULL,
	"rollup" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"id" serial PRIMARY KEY NOT NULL,
	"mac" text NOT NULL,
	"ip" text NOT NULL,
	"vendor" text,
	"hostname" text,
	"name" text,
	"tags" text,
	"trusted" boolean DEFAULT false NOT NULL,
	"is_gateway" boolean DEFAULT false NOT NULL,
	"blocked" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'up' NOT NULL,
	"last_rtt" real,
	"last_loss" real,
	"first_seen" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "devices_mac_unique" UNIQUE("mac")
);
--> statement-breakpoint
CREATE TABLE "latency_samples" (
	"id" serial PRIMARY KEY NOT NULL,
	"device_id" integer,
	"target" text NOT NULL,
	"ts" timestamp with time zone DEFAULT now() NOT NULL,
	"rtt_min" real,
	"rtt_avg" real,
	"rtt_max" real,
	"jitter" real,
	"loss" real DEFAULT 0 NOT NULL,
	"rollup" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "port_scans" (
	"id" serial PRIMARY KEY NOT NULL,
	"device_id" integer NOT NULL,
	"port" integer NOT NULL,
	"protocol" text DEFAULT 'tcp' NOT NULL,
	"service" text,
	"state" text DEFAULT 'open' NOT NULL,
	"risky" boolean DEFAULT false NOT NULL,
	"scanned_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "protocol_samples" (
	"id" serial PRIMARY KEY NOT NULL,
	"ts" timestamp with time zone DEFAULT now() NOT NULL,
	"tcp" integer DEFAULT 0 NOT NULL,
	"udp" integer DEFAULT 0 NOT NULL,
	"icmp" integer DEFAULT 0 NOT NULL,
	"dns" integer DEFAULT 0 NOT NULL,
	"http" integer DEFAULT 0 NOT NULL,
	"arp" integer DEFAULT 0 NOT NULL,
	"other" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb
);
--> statement-breakpoint
CREATE TABLE "status_checks" (
	"id" serial PRIMARY KEY NOT NULL,
	"device_id" integer NOT NULL,
	"ts" timestamp with time zone DEFAULT now() NOT NULL,
	"up" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" text DEFAULT 'viewer' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "bandwidth_samples" ADD CONSTRAINT "bandwidth_samples_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "latency_samples" ADD CONSTRAINT "latency_samples_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "port_scans" ADD CONSTRAINT "port_scans_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "status_checks" ADD CONSTRAINT "status_checks_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alerts_ts" ON "alerts" USING btree ("ts");--> statement-breakpoint
CREATE INDEX "bandwidth_ts" ON "bandwidth_samples" USING btree ("ts");--> statement-breakpoint
CREATE INDEX "latency_target_ts" ON "latency_samples" USING btree ("target","ts");--> statement-breakpoint
CREATE INDEX "port_scans_device" ON "port_scans" USING btree ("device_id");--> statement-breakpoint
CREATE INDEX "status_checks_device_ts" ON "status_checks" USING btree ("device_id","ts");