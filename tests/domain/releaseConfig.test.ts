import { describe, expect, it } from 'vitest';

import appConfig from '../../app.json';
import packageConfig from '../../package.json';
import { APPLICATION_VERSION } from '@/domain/archives/types';

const app = appConfig.expo;
const android = app.android;

describe('release configuration', () => {
  it('removes unnecessary permissions contributed by native dependencies', () => {
    expect(android.blockedPermissions).toEqual(expect.arrayContaining([
      'android.permission.CAMERA',
      'android.permission.RECORD_AUDIO',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.SYSTEM_ALERT_WINDOW',
    ]));
  });

  it('keeps the product version in one place', () => {
    expect(packageConfig.version).toBe('1.1.0');
    expect(app.version).toBe(packageConfig.version);
    expect(APPLICATION_VERSION).toBe(packageConfig.version);
  });

  it('keeps the stable Android identity and update-safe version code', () => {
    expect(app.name).toBe('Microverse');
    expect(app.slug).toBe('microverse');
    expect(android.package).toBe('com.microverse.app');
    expect(android.versionCode).toBe(2);
  });

  it('does not enable Android cloud backup for local-only worlds', () => {
    expect(android.allowBackup).toBe(false);
  });

  it('does not request recording or camera permissions for local capture', () => {
    const audio = app.plugins.find(
      (entry) => Array.isArray(entry) && entry[0] === 'expo-audio',
    ) as unknown as [string, Record<string, unknown>] | undefined;
    expect(audio?.[1].recordAudioAndroid).toBe(false);
    expect(audio?.[1].enableBackgroundPlayback).toBe(false);
    expect(android.permissions).toEqual([]);
  });
});
