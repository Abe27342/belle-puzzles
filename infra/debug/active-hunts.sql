SELECT a.guild_id, h.id AS hunt_id, h.name, h.revision, h.updated_at
FROM active_hunts AS a
JOIN hunts AS h ON h.id = a.hunt_id
ORDER BY h.updated_at DESC, a.guild_id;
