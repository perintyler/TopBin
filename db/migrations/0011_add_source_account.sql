-- Add source_account column to track which account produced each highlight
ALTER TABLE highlights ADD COLUMN source_account TEXT;
