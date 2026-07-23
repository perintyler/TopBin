-- db/seed-stat-types.sql
-- Seed stat_types table with common football statistics

-- Possession
INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('possession', 'Possession', 'Ball possession percentage', 'decimal', 'percent', 2, 0.0, 1.0, '["sofascore", "fbref", "espn"]', 1, 'general');

-- Shots
INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('shots_total', 'Total Shots', 'Total number of shots attempted', 'int', 'count', NULL, 0, NULL, '["sofascore", "fbref", "espn"]', 1, 'shooting');

INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('shots_on_target', 'Shots on Target', 'Shots that were on target', 'int', 'count', NULL, 0, NULL, '["sofascore", "fbref", "espn"]', 1, 'shooting');

INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('shot_accuracy', 'Shot Accuracy', 'Percentage of shots on target', 'decimal', 'percent', 2, 0.0, 1.0, '["sofascore", "fbref"]', 1, 'shooting');

-- Expected Goals (xG)
INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('xg', 'Expected Goals (xG)', 'Expected goals based on shot quality', 'decimal', 'xg', 2, 0.0, NULL, '["fbref", "sofascore"]', 1, 'shooting');

-- Passing
INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('passes_total', 'Total Passes', 'Total number of passes attempted', 'int', 'count', NULL, 0, NULL, '["sofascore", "fbref", "espn"]', 1, 'passing');

INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('passes_completed', 'Passes Completed', 'Number of successful passes', 'int', 'count', NULL, 0, NULL, '["sofascore", "fbref", "espn"]', 1, 'passing');

INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('pass_accuracy', 'Pass Accuracy', 'Percentage of passes completed', 'decimal', 'percent', 2, 0.0, 1.0, '["sofascore", "fbref", "espn"]', 1, 'passing');

-- Defensive
INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('tackles', 'Tackles', 'Number of tackles made', 'int', 'count', NULL, 0, NULL, '["sofascore", "fbref"]', 1, 'defensive');

INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('interceptions', 'Interceptions', 'Number of interceptions', 'int', 'count', NULL, 0, NULL, '["sofascore", "fbref"]', 1, 'defensive');

INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('clearances', 'Clearances', 'Number of clearances', 'int', 'count', NULL, 0, NULL, '["sofascore", "fbref"]', 1, 'defensive');

INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('blocks', 'Blocks', 'Number of blocked shots', 'int', 'count', NULL, 0, NULL, '["sofascore", "fbref"]', 1, 'defensive');

-- Disciplinary
INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('fouls', 'Fouls', 'Number of fouls committed', 'int', 'count', NULL, 0, NULL, '["sofascore", "fbref", "espn"]', 0, 'disciplinary');

INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('yellow_cards', 'Yellow Cards', 'Number of yellow cards', 'int', 'count', NULL, 0, NULL, '["sofascore", "fbref", "espn"]', 0, 'disciplinary');

INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('red_cards', 'Red Cards', 'Number of red cards', 'int', 'count', NULL, 0, NULL, '["sofascore", "fbref", "espn"]', 0, 'disciplinary');

-- Goalkeeping
INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('saves', 'Saves', 'Number of saves made by goalkeeper', 'int', 'count', NULL, 0, NULL, '["sofascore", "fbref"]', 1, 'goalkeeping');

-- Formation
INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('formation', 'Formation', 'Team formation (e.g., 4-3-3)', 'text', 'formation', NULL, NULL, NULL, '["sofascore", "fbref", "fotmob"]', NULL, 'general');

-- Corners
INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('corners', 'Corner Kicks', 'Number of corner kicks', 'int', 'count', NULL, 0, NULL, '["sofascore", "fbref", "espn"]', 1, 'general');

-- Offsides
INSERT OR REPLACE INTO stat_types (stat_type, display_name, description, value_type, unit, decimal_places, min_value, max_value, preferred_sources, higher_is_better, category)
VALUES ('offsides', 'Offsides', 'Number of offsides', 'int', 'count', NULL, 0, NULL, '["sofascore", "fbref", "espn"]', 0, 'general');
