INSERT INTO persons (person_key, display_name, project_name) VALUES ('person1', 'Person 1', '') ON CONFLICT (person_key) DO NOTHING;
--> statement-breakpoint
INSERT INTO persons (person_key, display_name, project_name) VALUES ('person2', 'Person 2', '') ON CONFLICT (person_key) DO NOTHING;
