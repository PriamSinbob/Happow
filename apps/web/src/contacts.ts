import { api, deviceId } from './api';
import { accessToken } from './auth';

/** Contacts, groups and the friends' view: calls over `api()`. */

export interface Contact {
  id: string;
  name: string | null;
  blocked: boolean;
  /** Both of you have each other: invitations and the friends' view work. */
  mutual: boolean;
  groups: number[];
}

export interface Group {
  id: number;
  name: string;
  members: number;
  /** Free-text tags. */
  tags?: string[];
  /** People not on Happow yet, by address. */
  emails?: string[];
  /** The live join link's token, if one was made. */
  link?: string | null;
  /** Upcoming events shared with the group. */
  events?: number;
}

/** A group you own or are in, with its upcoming events you can see: one list of its parties. */
export interface GroupWithEvents {
  id: number;
  name: string;
  tags: string[];
  own: boolean;
  ownerName: string | null;
  members: number;
  events: {
    id: string;
    title: string;
    start_at: string;
    end_at: string;
    venue_name: string | null;
    status: string;
    /** Your answer: pending, accepted, maybe or declined; null for your own events. */
    answer: string | null;
  }[];
}

export interface ContactBook {
  contacts: Contact[];
  groups: Group[];
  /** Your live contact link's token, if you made one. */
  link: string | null;
}

const authed = async () => ({ token: await accessToken() });

/** The name friends see (contacts, invitations, guest lists). */
export async function saveName(name: string): Promise<void> {
  await api('me', { token: await accessToken(), method: 'PUT', body: { displayName: name } });
}

export const contactLinkUrl = (token: string) => `${window.location.origin}/c/${token}`;

export async function loadContacts(): Promise<ContactBook> {
  return api<ContactBook>('contacts', await authed());
}

/** A new contact link (the old one stops working). */
export async function newContactLink(): Promise<string> {
  const { token } = await api<{ token: string }>('contacts/link', {
    ...(await authed()),
    body: {},
  });
  return token;
}

/** Whose link this is; works before signing in. */
export async function contactLinkName(token: string): Promise<string | null> {
  const { name } = await api<{ name: string | null }>(`contacts/link/${token}`);
  return name;
}

export async function acceptContactLink(
  token: string,
): Promise<{ id: string; name: string | null }> {
  return api(`contacts/link/${token}`, { ...(await authed()), body: {} });
}

export async function changeContact(id: string, action: 'remove' | 'block' | 'unblock') {
  await api(`contacts/${id}`, { ...(await authed()), body: { action } });
}

export async function saveGroup(input: {
  id?: number;
  name: string;
  members?: string[];
  tags?: string[];
  emails?: string[];
}) {
  return api<{ id: number }>('contacts/groups', { ...(await authed()), body: input });
}

export async function deleteGroup(id: number) {
  await api(`contacts/groups/${id}`, { ...(await authed()), method: 'DELETE' });
}

export const groupLinkUrl = (token: string) => `${window.location.origin}/g/${token}`;

/** A new join link for a group you own (the old one stops working). */
export async function newGroupLink(id: number): Promise<string> {
  const { token } = await api<{ token: string }>(`contacts/groups/${id}/link`, {
    ...(await authed()),
    body: {},
  });
  return token;
}

export interface GroupLinkInfo {
  id: number;
  name: string;
  tags: string[];
  ownerName: string | null;
  members: number;
}

/** The group behind a join link; works before signing in. Null when the link is gone. */
export async function groupLinkInfo(token: string): Promise<GroupLinkInfo | null> {
  try {
    return await api<GroupLinkInfo>(`groups/join/${token}`);
  } catch {
    return null;
  }
}

export async function joinGroup(token: string): Promise<{ id: number; name: string }> {
  return api(`groups/join/${token}`, { ...(await authed()), body: {} });
}

export async function loadGroups(): Promise<GroupWithEvents[]> {
  const { groups } = await api<{ groups: GroupWithEvents[] }>('groups', await authed());
  return groups ?? [];
}

export async function leaveGroup(id: number) {
  await api(`groups/${id}/membership`, { ...(await authed()), method: 'DELETE' });
}

/** Addresses typed into a box: split on commas, semicolons, spaces and new lines. */
export const splitEmails = (text: string): string[] => [
  ...new Set(
    text
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)),
  ),
];

export interface FriendsView {
  /** You show yourself on this event (the account switch, or this event's override). */
  shown: boolean;
  /** This event's override: true or false, or null for the account switch. */
  override: boolean | null;
  friends: { name: string; kinds: ('going' | 'onway' | 'here')[] }[];
  /** Friends who came through your share links (the share-link count, with names). */
  fromMyLinks: string[];
}

export async function loadFriends(eventId: string): Promise<FriendsView> {
  return api<FriendsView>('friends', {
    ...(await authed()),
    body: { eventId, deviceId: deviceId() },
  });
}

export async function setFriendsOverride(eventId: string, show: boolean | null) {
  await api('friends', { ...(await authed()), method: 'PUT', body: { eventId, show } });
}
