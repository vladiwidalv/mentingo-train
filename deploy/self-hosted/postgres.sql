-- Runs once in a new pgvector volume, using the image's initdb superuser.
\set ON_ERROR_STOP on
\getenv admin_password MT_ADMIN_PASSWORD
\getenv ops_password MT_OPS_PASSWORD
\getenv runtime_password MT_RUNTIME_PASSWORD
BEGIN;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE ROLE mentingo_admin LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS PASSWORD :'admin_password';
CREATE ROLE mentingo_ops LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS PASSWORD :'ops_password';
CREATE ROLE lms_app_user LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'runtime_password';
GRANT lms_app_user TO mentingo_admin;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO mentingo_admin;
GRANT USAGE ON SCHEMA public TO lms_app_user, mentingo_ops;
GRANT CONNECT, CREATE ON DATABASE mentingo TO mentingo_admin;
ALTER DEFAULT PRIVILEGES FOR ROLE mentingo_admin IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO lms_app_user, mentingo_ops;
ALTER DEFAULT PRIVILEGES FOR ROLE mentingo_admin IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO lms_app_user, mentingo_ops;
COMMIT;
