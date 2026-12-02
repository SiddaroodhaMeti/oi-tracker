-- One-time setup, run as a MySQL admin (e.g. root) in MySQL Workbench or the mysql client.
-- Creates the app database, a separate test database, and a user that can only access those two.
--
-- Before running: replace CHANGE_ME with a password of your choice, and put the same
-- password in backend/.env as MYSQL_PASSWORD. Tables are created by the app itself
-- (see ../ddl), so nothing else is needed here.

CREATE DATABASE IF NOT EXISTS oi_tracker      CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE IF NOT EXISTS oi_tracker_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE USER IF NOT EXISTS 'oi_tracker'@'localhost' IDENTIFIED BY 'CHANGE_ME';

GRANT ALL PRIVILEGES ON oi_tracker.*      TO 'oi_tracker'@'localhost';
GRANT ALL PRIVILEGES ON oi_tracker_test.* TO 'oi_tracker'@'localhost';
