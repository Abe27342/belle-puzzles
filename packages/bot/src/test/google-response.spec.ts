import { afterEach, expect, it, vi } from 'vitest';
import {
	getByDataFilter,
	updateSheet,
	updateSheetValues,
} from '../integrations/google.js';

const request = vi.hoisted(() => vi.fn());
vi.mock('googleapis', () => ({
	google: {
		auth: { GoogleAuth: class {} },
		options() {},
		sheets: () => ({
			spreadsheets: {
				values: { batchUpdate: request },
				batchUpdate: request,
				getByDataFilter: request,
			},
		}),
	},
}));

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

it.each([
	['getByDataFilter', getByDataFilter],
	['updateSheet', updateSheet],
	['updateValues', updateSheetValues],
] as const)(
	'logs only the unexpected %s status and leaves SDK rejections untouched',
	async (operation, call) => {
		vi.stubEnv('GOOGLE_API_KEY', '{}');
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const raw = vi.spyOn(console, 'log').mockImplementation(() => {});
		request.mockResolvedValueOnce({
			status: 503,
			statusText: 'private status',
			data: 'private sheet',
		});
		await expect(call({})).rejects.toThrow(
			'Issue updating data: private status'
		);
		expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({
			event: 'google.sheets.unexpected_status',
			operation,
			status: 503,
		});
		expect(log.mock.calls.flat().join('')).not.toContain('private');
		expect(raw).not.toHaveBeenCalled();

		const sdkError = new Error('SDK rejected');
		request.mockRejectedValueOnce(sdkError);
		await expect(call({})).rejects.toBe(sdkError);
	}
);
