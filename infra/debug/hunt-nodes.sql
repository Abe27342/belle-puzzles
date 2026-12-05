SELECT type, name, status,
       discord_channel_id IS NOT NULL AS has_channel,
       sheet_id IS NOT NULL AS has_sheet
FROM hunt_nodes
WHERE hunt_id = :'hunt'::uuid
ORDER BY type, name, id;
