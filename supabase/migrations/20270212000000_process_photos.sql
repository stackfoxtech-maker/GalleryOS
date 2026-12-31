-- A picture of the work being made (S-PUB-18 "Process photos").
ALTER TABLE media
    DROP CONSTRAINT media_role_check,
    ADD CONSTRAINT media_role_check CHECK (role IN ('view','detail','back','signature','installation','process','condition'));
