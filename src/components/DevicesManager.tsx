import React, { useState } from 'react';
import {
  Laptop,
  Monitor,
  Pencil,
  Plus,
  Router,
  Smartphone,
  Trash2,
  Cpu,
  X,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, makeSafeId, OperationType } from '../lib/firebase';
import { useLanguage } from '../context/LanguageContext';
import type { DeviceCategory, DeviceRecord } from '../types';

interface DevicesManagerProps {
  userId: string;
  devices: DeviceRecord[];
  onStartChatWithDevice: (device: DeviceRecord) => void;
}

const CATEGORIES: DeviceCategory[] = [
  'Windows',
  'macOS',
  'Android',
  'iOS',
  'Hardware',
  'Network',
];

function getCategoryIcon(category: DeviceCategory) {
  switch (category) {
    case 'Windows':
    case 'macOS':
      return <Laptop className="w-4 h-4 text-slate-500 shrink-0" />;
    case 'Android':
    case 'iOS':
      return <Smartphone className="w-4 h-4 text-slate-500 shrink-0" />;
    case 'Network':
      return <Router className="w-4 h-4 text-slate-500 shrink-0" />;
    case 'Hardware':
    default:
      return <Cpu className="w-4 h-4 text-slate-500 shrink-0" />;
  }
}

export function DevicesManager({
  userId,
  devices,
  onStartChatWithDevice,
}: DevicesManagerProps) {
  const { t } = useLanguage();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DeviceRecord | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<DeviceCategory>('Windows');
  const [osVersion, setOsVersion] = useState('');
  const [modelNumber, setModelNumber] = useState('');
  const [serialLast4, setSerialLast4] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const openNew = () => {
    setEditing(null);
    setName('');
    setCategory('Windows');
    setOsVersion('');
    setModelNumber('');
    setSerialLast4('');
    setNotes('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (device: DeviceRecord) => {
    setEditing(device);
    setName(device.name);
    setCategory(device.category);
    setOsVersion(device.osVersion);
    setModelNumber(device.modelNumber || '');
    setSerialLast4(device.serialLast4 || '');
    setNotes(device.notes || '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !osVersion.trim()) {
      setFormError('Device name and OS/firmware version are required.');
      return;
    }

    setSaving(true);
    setFormError(null);

    try {
      if (editing) {
        await updateDoc(doc(db, 'devices', editing.id), {
          name: name.trim().slice(0, 120),
          category,
          osVersion: osVersion.trim().slice(0, 80),
          modelNumber: modelNumber.trim().slice(0, 100),
          serialLast4: serialLast4.trim().slice(0, 12),
          notes: notes.trim().slice(0, 500),
          updatedAt: serverTimestamp(),
        });
      } else {
        const id = makeSafeId('dev');
        await setDoc(doc(db, 'devices', id), {
          id,
          ownerId: userId,
          name: name.trim().slice(0, 120),
          category,
          osVersion: osVersion.trim().slice(0, 80),
          modelNumber: modelNumber.trim().slice(0, 100),
          serialLast4: serialLast4.trim().slice(0, 12),
          notes: notes.trim().slice(0, 500),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setModalOpen(false);
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          editing ? OperationType.UPDATE : OperationType.CREATE,
          'devices'
        );
      } catch (wrapped) {
        setFormError(wrapped instanceof Error ? wrapped.message : 'Failed to save device');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (deviceId: string) => {
    try {
      await deleteDoc(doc(db, 'devices', deviceId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `devices/${deviceId}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            {t.devicesTitle}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {t.devicesSubtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          {t.registerDevice}
        </button>
      </div>

      {devices.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-3">
          <Monitor className="w-8 h-8 text-slate-400 mx-auto" />
          <h2 className="text-base font-semibold text-slate-900">
            {t.noDevicesTitle}
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            {t.noDevicesDesc}
          </p>
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
          >
            <Plus className="w-4 h-4" />
            {t.registerFirstDevice}
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Device Name</th>
                  <th className="py-3 px-4">Platform</th>
                  <th className="py-3 px-4">OS / Firmware</th>
                  <th className="py-3 px-4">Model &amp; Serial</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {devices.map((device) => (
                  <tr
                    key={device.id}
                    className="hover:bg-slate-50 transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5">
                        {getCategoryIcon(device.category)}
                        <div>
                          <div className="font-medium text-slate-900">
                            {device.name}
                          </div>
                          {device.notes && (
                            <div className="text-xs text-slate-500 truncate max-w-xs">
                              {device.notes}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-700 whitespace-nowrap">
                      {device.category}
                    </td>
                    <td className="py-3.5 px-4 text-slate-700 font-mono text-xs tabular-nums">
                      {device.osVersion}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 text-xs">
                      <span>{device.modelNumber || 'Unspecified model'}</span>
                      {device.serialLast4 && (
                        <>
                          <span className="mx-1.5 text-slate-400">·</span>
                          <span className="font-mono tabular-nums">
                            SN *{device.serialLast4}
                          </span>
                        </>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onStartChatWithDevice(device)}
                          className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 rounded hover:bg-blue-100 transition-colors whitespace-nowrap"
                        >
                          {t.troubleshoot}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(device)}
                          aria-label={`Edit ${device.name}`}
                          className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100 transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(device.id)}
                          aria-label={`Delete ${device.name}`}
                          className="p-1.5 text-slate-500 hover:text-red-600 rounded hover:bg-red-50 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-semibold text-slate-900">
                {editing ? 'Update Device' : 'Register New Device'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Device Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Office Workstation or Personal iPhone"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as DeviceCategory)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    OS / Firmware Version
                  </label>
                  <input
                    type="text"
                    value={osVersion}
                    onChange={(e) => setOsVersion(e.target.value)}
                    placeholder="e.g., Windows 11 24H2"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Model Number
                  </label>
                  <input
                    type="text"
                    value={modelNumber}
                    onChange={(e) => setModelNumber(e.target.value)}
                    placeholder="e.g., Dell XPS 15 9530"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Serial Last 4
                  </label>
                  <input
                    type="text"
                    value={serialLast4}
                    onChange={(e) => setSerialLast4(e.target.value)}
                    placeholder="e.g., 84A2"
                    maxLength={12}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Diagnostic Notes
                </label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  placeholder="Optional hardware notes, peripherals, or network setup"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {formError && (
                <p className="text-xs text-red-600">{formError}</p>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors"
                >
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Register Device'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
