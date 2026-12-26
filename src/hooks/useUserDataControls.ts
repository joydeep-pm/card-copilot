import { useState, useCallback } from 'react';
import { Alert, Share } from 'react-native';
import {
  exportUserIngestedData,
  deleteUserIngestedData,
} from '@/db/operations/userDataControls';
import { trackAnalyticsEvent, trackRuntimeError } from '@/analytics/events';
import { triggerMotionHaptic } from '@/ui/motion/haptics';

export type DataActionStatus = 'idle' | 'running' | 'success' | 'failed';

export interface UseUserDataControlsResult {
  exportStatus: DataActionStatus;
  deleteStatus: DataActionStatus;
  lastExportAt: number | null;
  lastDeleteAt: number | null;
  handleExportData: () => Promise<void>;
  handleDeleteData: () => void;
}

export function useUserDataControls(
  userId: number,
  logConsentAudit?: (
    consentKey: string,
    eventType: string,
    previousValue: string | null,
    newValue: string | null,
    source?: string,
  ) => void,
): UseUserDataControlsResult {
  const [exportStatus, setExportStatus] = useState<DataActionStatus>('idle');
  const [deleteStatus, setDeleteStatus] = useState<DataActionStatus>('idle');
  const [lastExportAt, setLastExportAt] = useState<number | null>(null);
  const [lastDeleteAt, setLastDeleteAt] = useState<number | null>(null);

  const handleExportData = useCallback(async () => {
    if (userId <= 0) return;
    setExportStatus('running');
    try {
      const bundle = await exportUserIngestedData(userId);
      const itemCount =
        bundle.summary.ingestionEvents +
        bundle.summary.consentAuditEvents +
        bundle.summary.preferences;
      triggerMotionHaptic('selection');
      logConsentAudit?.('user_data_export', 'updated', null, `${itemCount} items`, 'settings_data_access');
      trackAnalyticsEvent('user_data_exported', { userId, items: itemCount });
      await Share.share({
        message: bundle.json,
        title: 'Card Co-Pilot Data Export',
      });
      setExportStatus('success');
      setLastExportAt(Date.now());
    } catch (error) {
      trackRuntimeError('user_data_export', error, { userId });
      setExportStatus('failed');
      Alert.alert('Export failed', 'Could not prepare your data export. Please try again.');
    }
  }, [userId, logConsentAudit]);

  const handleDeleteData = useCallback(() => {
    if (userId <= 0) return;
    setDeleteStatus('running');

    const runDelete = async () => {
      try {
        const preview = await deleteUserIngestedData(userId, { dryRun: true });
        const total =
          preview.deleted.ingestionEvents +
          preview.deleted.consentAuditEvents +
          preview.deleted.preferences;

        if (total === 0) {
          setDeleteStatus('idle');
          Alert.alert('Nothing to delete', 'No ingested data found for your account.');
          return;
        }

        Alert.alert(
          'Delete ingested data?',
          `This will permanently remove ${total} items:\n\u2022 ${preview.deleted.ingestionEvents} ingestion events\n\u2022 ${preview.deleted.consentAuditEvents} consent log entries\n\u2022 ${preview.deleted.preferences} data preferences\n\nThis cannot be undone.`,
          [
            {
              text: 'Cancel',
              style: 'cancel',
              onPress: () => setDeleteStatus('idle'),
            },
            {
              text: 'Delete',
              style: 'destructive',
              onPress: async () => {
                try {
                  const result = await deleteUserIngestedData(userId, { dryRun: false });
                  const deletedTotal =
                    result.deleted.ingestionEvents +
                    result.deleted.consentAuditEvents +
                    result.deleted.preferences;
                  triggerMotionHaptic('selection');
                  trackAnalyticsEvent('user_data_deleted', { userId, items: deletedTotal });
                  logConsentAudit?.('user_data_delete', 'updated', `${total} items`, '0 items', 'settings_data_access');
                  setDeleteStatus('success');
                  setLastDeleteAt(Date.now());
                  Alert.alert('Data deleted', `${deletedTotal} items have been permanently removed.`);
                } catch (err) {
                  trackRuntimeError('user_data_delete', err, { userId });
                  setDeleteStatus('failed');
                  Alert.alert('Delete failed', 'Could not remove your data. Please try again.');
                }
              },
            },
          ],
        );
      } catch (error) {
        trackRuntimeError('user_data_delete', error, { userId });
        setDeleteStatus('failed');
        Alert.alert('Delete failed', 'Could not remove your data. Please try again.');
      }
    };

    void runDelete();
  }, [userId, logConsentAudit]);

  return {
    exportStatus,
    deleteStatus,
    lastExportAt,
    lastDeleteAt,
    handleExportData,
    handleDeleteData,
  };
}
