-- A cover a publisher chose for a package (a 16:9 picture, hub/worker.ts): the R2 key of the image, shown on its card in
-- place of the covers packed with each version. NULL: the packed covers.
ALTER TABLE packages ADD COLUMN cover TEXT;
