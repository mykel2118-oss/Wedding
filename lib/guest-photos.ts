import { changeLive, readLive, uploadBlob, type LiveGuestPhoto } from "./live";
import { guestPhotosArePublic } from "./time";

export const GUEST_PHOTO_LIMIT = 500;
export const GUEST_PHOTO_PER_PERSON = 20;

export type GuestPhoto = {
  id: string;
  name: string;
  src: string;
  width: number | null;
  height: number | null;
  sortOrder: number;
};

function toPublic(photo: LiveGuestPhoto): GuestPhoto {
  return {
    id: photo.id,
    name: photo.name,
    src: photo.remoteUrl,
    width: photo.width,
    height: photo.height,
    sortOrder: photo.sortOrder,
  };
}

function byOrder(a: LiveGuestPhoto, b: LiveGuestPhoto) {
  return a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt);
}

function samePerson(photo: LiveGuestPhoto, inviteId: string, person: string) {
  if (photo.inviteId !== inviteId) return false;
  const who = (photo.person || photo.name).trim().toLowerCase();
  return who === person.trim().toLowerCase();
}

export function photosForPerson(photos: LiveGuestPhoto[], inviteId: string, person: string): number {
  return photos.filter((photo) => samePerson(photo, inviteId, person)).length;
}

export async function listGuestPhotos(): Promise<GuestPhoto[]> {
  const state = await readLive();
  return [...state.guestPhotos].sort(byOrder).map(toPublic);
}

export async function listPublicGuestPhotos(): Promise<GuestPhoto[]> {
  if (!guestPhotosArePublic()) return [];
  return listGuestPhotos();
}

export async function remainingGuestPhotos(inviteId: string, person: string): Promise<number> {
  const state = await readLive();
  return Math.max(0, GUEST_PHOTO_PER_PERSON - photosForPerson(state.guestPhotos, inviteId, person));
}

export async function addGuestPhoto(input: {
  id: string;
  name: string;
  inviteId: string;
  person: string;
  buf: Buffer;
  width: number | null;
  height: number | null;
}): Promise<{ photo: GuestPhoto | null; remaining: number; full: boolean; albumFull: boolean }> {
  const existing = await readLive();
  if (existing.guestPhotos.length >= GUEST_PHOTO_LIMIT) {
    return { photo: null, remaining: 0, full: false, albumFull: true };
  }
  if (photosForPerson(existing.guestPhotos, input.inviteId, input.person) >= GUEST_PHOTO_PER_PERSON) {
    return { photo: null, remaining: 0, full: true, albumFull: false };
  }
  const remoteUrl = await uploadBlob(input.buf, `${input.id}.jpg`);
  const createdAt = new Date().toISOString();
  let blocked: "album" | "person" | null = null;
  const saved = await changeLive((state) => {
    if (state.guestPhotos.some((row) => row.id === input.id)) return;
    if (state.guestPhotos.length >= GUEST_PHOTO_LIMIT) {
      blocked = "album";
      return;
    }
    if (photosForPerson(state.guestPhotos, input.inviteId, input.person) >= GUEST_PHOTO_PER_PERSON) {
      blocked = "person";
      return;
    }
    const sortOrder = state.guestPhotos.reduce((max, row) => Math.max(max, row.sortOrder), 0) + 1;
    state.guestPhotos.push({
      id: input.id,
      name: input.name,
      inviteId: input.inviteId,
      person: input.person,
      remoteUrl,
      width: input.width,
      height: input.height,
      sortOrder,
      createdAt,
    });
  });
  const remaining = Math.max(0, GUEST_PHOTO_PER_PERSON - photosForPerson(saved.guestPhotos, input.inviteId, input.person));
  const row = saved.guestPhotos.find((photo) => photo.id === input.id);
  if (!row) {
    return {
      photo: null,
      remaining,
      full: blocked === "person" || remaining === 0,
      albumFull: blocked === "album",
    };
  }
  return { photo: toPublic(row), remaining, full: false, albumFull: false };
}

export async function deleteGuestPhoto(id: string): Promise<boolean> {
  const existing = await readLive();
  if (!existing.guestPhotos.some((photo) => photo.id === id)) return false;
  await changeLive((state) => {
    state.guestPhotos = state.guestPhotos.filter((photo) => photo.id !== id);
  });
  const still = await readLive();
  return !still.guestPhotos.some((photo) => photo.id === id);
}

export async function reorderGuestPhotos(orderedIds: string[]): Promise<GuestPhoto[] | null> {
  const existing = await readLive();
  const have = existing.guestPhotos.map((photo) => photo.id).sort();
  const want = [...orderedIds].sort();
  if (have.length !== want.length || have.some((id, index) => id !== want[index])) return null;
  await changeLive((state) => {
    const ids = new Set(state.guestPhotos.map((photo) => photo.id));
    if (orderedIds.length !== state.guestPhotos.length || orderedIds.some((id) => !ids.has(id))) return;
    orderedIds.forEach((id, index) => {
      const row = state.guestPhotos.find((photo) => photo.id === id);
      if (row) row.sortOrder = index + 1;
    });
    state.guestPhotos.sort(byOrder);
  });
  const saved = await listGuestPhotos();
  if (saved.length !== orderedIds.length || saved.some((photo, index) => photo.id !== orderedIds[index])) return null;
  return saved;
}
