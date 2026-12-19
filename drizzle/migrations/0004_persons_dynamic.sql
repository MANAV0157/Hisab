-- People become dynamic: persons get a uuid id, categories/expenses reference
-- person_id (FK cascade), and expenses gain an optional receipt photo.
-- Existing person1/person2 rows are carried over with fresh uuids.
CREATE TABLE "persons_new" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "display_name" text NOT NULL,
  "project_name" text DEFAULT '' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "persons_new" ("display_name", "project_name", "created_at", "updated_at")
SELECT "display_name", "project_name", now(), "updated_at" FROM "persons" ORDER BY "person_key";
--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "person_id" uuid;
--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "person_id" uuid;
--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "image_key" text;
--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "image_token" text;
--> statement-breakpoint
-- Map old person_key -> new uuid by display_name (person1 -> 'Person 1', person2 -> 'Person 2').
UPDATE "categories" c SET "person_id" = p."id"
  FROM "persons" old, "persons_new" p
  WHERE c."person_key" = old."person_key" AND p."display_name" = old."display_name";
--> statement-breakpoint
UPDATE "expenses" e SET "person_id" = p."id"
  FROM "persons" old, "persons_new" p
  WHERE e."person_key" = old."person_key" AND p."display_name" = old."display_name";
--> statement-breakpoint
ALTER TABLE "categories" DROP COLUMN "person_key";
--> statement-breakpoint
ALTER TABLE "expenses" DROP COLUMN "person_key";
--> statement-breakpoint
DROP TABLE "persons";
--> statement-breakpoint
ALTER TABLE "persons_new" RENAME TO "persons";
--> statement-breakpoint
ALTER TABLE "categories" ALTER COLUMN "person_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "expenses" ALTER COLUMN "person_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
DROP INDEX IF EXISTS "categories_person_idx";
--> statement-breakpoint
DROP INDEX IF EXISTS "categories_person_name_uq";
--> statement-breakpoint
DROP INDEX IF EXISTS "expenses_person_idx";
--> statement-breakpoint
CREATE INDEX "categories_person_idx" ON "categories" USING btree ("person_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "categories_person_name_uq" ON "categories" USING btree ("person_id", lower("name"));
--> statement-breakpoint
CREATE INDEX "expenses_person_idx" ON "expenses" USING btree ("person_id");
