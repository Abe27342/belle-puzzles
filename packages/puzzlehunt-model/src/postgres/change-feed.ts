import { huntRevisionNotificationSchema } from '../http/protocol.js';
import type { HuntScope } from '../document.js';

export class HuntChangesUnavailableError extends Error {
	constructor() {
		super('Puzzlehunt change notifications are temporarily unavailable.');
		this.name = 'HuntChangesUnavailableError';
	}
}

export interface HuntChangeFeed {
	subscribe(
		huntId: string,
		revision: (value: number) => void,
		disconnected: () => void
	): () => void;
}

export interface HuntListenerConnection {
	connect(): Promise<unknown>;
	query(text: string): Promise<unknown>;
	end(): Promise<void>;
	on(event: 'error', listener: (error: Error) => void): unknown;
	on(event: 'end', listener: () => void): unknown;
	on(
		event: 'notification',
		listener: (notification: { channel: string; payload?: string }) => void
	): unknown;
}

interface Subscriber {
	revision: (value: number) => void;
	disconnected: () => void;
}

/** One dedicated LISTEN connection per host, never a pooled transaction connection. */
export class PostgresHuntChangeFeed implements HuntChangeFeed {
	private connection: HuntListenerConnection | undefined;
	private connecting: Promise<void> | undefined;
	private ready = false;
	private stopped = false;
	private retry: ReturnType<typeof setTimeout> | undefined;
	private retryMs = 1000;
	private readonly subscribers = new Map<string, Set<Subscriber>>();

	constructor(
		private readonly createConnection: () => HuntListenerConnection,
		private readonly onError: (error: unknown) => void = console.error,
		private readonly onHuntChanged?: (scope: HuntScope) => void,
		/** No guild means the listener (re)connected: selections may have changed while offline. */
		private readonly onActiveChanged?: (guildId?: string) => void
	) {}

	/** Resolves after the first LISTEN attempt; failed connections retry in the background. */
	start(): Promise<void> {
		if (this.stopped) {
			throw new Error('A closed change feed cannot be restarted.');
		}
		if (!this.connection && !this.connecting && !this.retry) {
			this.connecting = this.connect().finally(() => {
				this.connecting = undefined;
			});
		}
		return this.connecting ?? Promise.resolve();
	}

	subscribe(
		huntId: string,
		revision: (value: number) => void,
		disconnected: () => void
	): () => void {
		if (!this.ready || this.stopped) {
			throw new HuntChangesUnavailableError();
		}
		const subscriber = { revision, disconnected };
		let listeners = this.subscribers.get(huntId);
		if (!listeners) {
			listeners = new Set();
			this.subscribers.set(huntId, listeners);
		}
		listeners.add(subscriber);
		return () => {
			listeners.delete(subscriber);
			if (
				listeners.size === 0 &&
				this.subscribers.get(huntId) === listeners
			) {
				this.subscribers.delete(huntId);
			}
		};
	}

	async close(): Promise<void> {
		this.stopped = true;
		this.ready = false;
		clearTimeout(this.retry);
		this.retry = undefined;
		this.disconnectSubscribers();
		const connection = this.connection;
		this.connection = undefined;
		if (connection) {
			await connection.end();
		}
		await this.connecting;
	}

	private async connect(): Promise<void> {
		let connection: HuntListenerConnection;
		try {
			connection = this.createConnection();
		} catch (error) {
			this.onError(error);
			this.scheduleRetry();
			return;
		}
		this.connection = connection;
		connection.on('error', (error) => this.failed(connection, error));
		connection.on('end', () =>
			this.failed(
				connection,
				new Error('PostgreSQL LISTEN connection ended.')
			)
		);
		connection.on('notification', (notification) => {
			if (!this.ready || this.connection !== connection) {
				return;
			}
			try {
				if (
					notification.channel === 'active_hunt_changed' &&
					this.onActiveChanged
				) {
					const { guildId } = JSON.parse(notification.payload ?? '');
					if (typeof guildId !== 'string' || !guildId) {
						throw new Error('Invalid active hunt notification.');
					}
					this.onActiveChanged(guildId);
					return;
				}
				if (notification.channel !== 'hunt_changed') {
					return;
				}
				const hint = huntRevisionNotificationSchema.parse(
					JSON.parse(notification.payload ?? '')
				);
				// Older writers send only huntId and revision, which still suffice for SSE.
				if (hint.guildId) {
					this.onHuntChanged?.({
						guildId: hint.guildId,
						huntId: hint.huntId,
					});
				}
				for (const subscriber of this.subscribers.get(hint.huntId) ??
					[]) {
					subscriber.revision(hint.revision);
				}
			} catch (error) {
				this.failed(connection, error);
			}
		});
		try {
			await connection.connect();
			await connection.query('LISTEN hunt_changed');
			if (this.onActiveChanged) {
				await connection.query('LISTEN active_hunt_changed');
			}
			if (this.connection === connection && !this.stopped) {
				this.ready = true;
				this.retryMs = 1000;
				this.onActiveChanged?.();
			}
		} catch (error) {
			this.failed(connection, error);
		}
	}

	private failed(connection: HuntListenerConnection, error: unknown): void {
		if (this.connection !== connection) {
			return;
		}
		this.connection = undefined;
		this.ready = false;
		this.onError(error);
		this.disconnectSubscribers();
		void connection.end().catch(this.onError);
		this.scheduleRetry();
	}

	private scheduleRetry(): void {
		if (!this.stopped) {
			this.retry = setTimeout(() => {
				this.retry = undefined;
				void this.start().catch(this.onError);
			}, this.retryMs);
			this.retry.unref();
			this.retryMs = Math.min(30000, this.retryMs * 2);
		}
	}

	private disconnectSubscribers(): void {
		const subscribers = [...this.subscribers.values()].flatMap(
			(listeners) => [...listeners]
		);
		this.subscribers.clear();
		for (const subscriber of subscribers) {
			subscriber.disconnected();
		}
	}
}
