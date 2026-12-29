UPDATE storage.buckets
SET file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']::text[]
WHERE id IN ('contest-banners', 'nominee-photos', 'organizer-avatars', 'sponsor-logos');
