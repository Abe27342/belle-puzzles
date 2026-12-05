SELECT j.node_id, n.name, j.target, j.attempts, j.available_at, j.last_error
FROM integration_jobs AS j
LEFT JOIN hunt_nodes AS n ON n.hunt_id = j.hunt_id AND n.id = j.node_id
WHERE j.hunt_id = :'hunt'::uuid
  AND j.completed_at IS NULL AND j.cancelled_at IS NULL
ORDER BY j.available_at, j.id
LIMIT 25;

\if :{?watch_seconds}
\watch :watch_seconds
\endif
