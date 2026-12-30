import React, { useLayoutEffect, useRef } from 'react';
import { accessName, buildHierarchy, levelOf, segmentOf, SENIOR_LEVELS } from '../utils/hierarchyTree';

// Admin Portal, "Hierarchy" tab: who reports to whom. To change it: Authorized tab, "Reports to".
//   users   the Admin Portal's user list
//   onOpen  (user) => void  a box or name was clicked: show that person in the list, where they are edited
const card = { background: '#fff', border: '1px solid #e2e8f0', borderRadius: '1rem', padding: '1.25rem 1.5rem', marginBottom: '1.25rem', boxShadow: '0 4px 12px rgba(0,0,0,0.03)', overflowX: 'auto' };
const heading = { margin: 0, fontSize: '1rem', color: '#0f172a' };
const hint = { margin: '0.25rem 0 0.75rem', fontSize: '0.8rem', color: '#64748b' };
const list = { listStyle: 'none', margin: 0, padding: 0 };
const tag = { padding: '0.1rem 0.5rem', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap' };

const placeOf = u => [u.section, u.subSection || u.rebmArea].filter(Boolean).join(' - ');

// What a GM or Chief Officer sees comes from the role, not from who is below them in the tree
const roleSees = u => {
  if (u.designation === 'Chief Officer') return 'Sees all proposals';
  if (u.designation !== 'GM') return '';
  return segmentOf(u.section) ? `Sees all ${segmentOf(u.section)} proposals` : '';
};

// each business has its own colour, as in the organisation diagram
const COLOURS = { Government: ['#16a34a', '#f0fdf4'], Enterprise: ['#0066FF', '#eff6ff'], SME: ['#7c3aed', '#f5f3ff'] };
const colourOf = u => (levelOf(u) < SENIOR_LEVELS['Chief Officer'] && COLOURS[segmentOf(u.section)]) || ['#0f172a', '#fff'];

const roleOf = u => (levelOf(u) === 1 ? 'Section Manager' : u.designation || 'Account Manager');

function Person({ user, onOpen }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem', padding: '0.35rem 0', fontSize: '0.85rem' }}>
      <button type="button" onClick={() => onOpen(user)} title={`Edit ${user.email}`} style={{ padding: 0, background: 'none', border: 'none', cursor: 'pointer', font: 'inherit', fontWeight: 700, color: '#0f172a', textDecoration: 'underline' }}>{user.name || user.email}</button>
      <span style={{ ...tag, background: '#eff6ff', color: '#1d4ed8' }}>{roleOf(user)}</span>
      <span style={{ color: '#64748b', fontSize: '0.78rem' }}>{placeOf(user)}</span>
      {roleSees(user) && <span style={{ ...tag, background: '#f0fdf4', color: '#15803d' }}>{roleSees(user)}</span>}
      {(user.extraAccess || []).map(a => (
        <span key={`${a.section} ${a.subSection}`} style={{ ...tag, background: '#fffbeb', color: '#92400e' }}>+ {accessName(a)} (view only)</span>
      ))}
    </div>
  );
}

// The chart's connecting lines need ::before / ::after, which inline styles cannot do
const LINE = '2px solid #94a3b8';
const chartCss = `
.org ul, ul.org { list-style: none; margin: 0; padding: 0; display: flex; justify-content: center; align-items: flex-start; }
.org ul { position: relative; padding-top: 18px; }
.org li { position: relative; display: flex; flex-direction: column; align-items: center; padding: 18px 5px 0; box-sizing: border-box; }
.org li::before, .org li::after { content: ''; position: absolute; top: 0; right: 50%; width: 50%; height: 18px; border-top: ${LINE}; box-sizing: border-box; }
.org li::after { right: auto; left: 50%; border-left: ${LINE}; }
.org li:first-child::before, .org li:last-child::after { border-top: 0; }
.org li:last-child::before { border-right: ${LINE}; }
.org li:only-child { padding-top: 0; }
.org li:only-child::before, .org li:only-child::after { display: none; }
ul.org > li { padding-top: 0; }
.org ul::before { content: ''; position: absolute; top: 0; left: calc(50% - 1px); height: 18px; border-left: ${LINE}; }
.org ul.stack { flex-direction: column; align-items: center; }
.org ul.stack > li { padding-top: 0; }
.org ul.stack > li + li { padding-top: 14px; }
.org ul.stack > li::before, .org ul.stack > li::after { display: none; }
.org ul.stack > li + li::before { display: block; top: 0; right: auto; left: calc(50% - 1px); width: 0; height: 14px; border-top: 0; border-left: ${LINE}; }
`;

function Box({ user, onOpen }) {
  return (
    <button type="button" onClick={() => onOpen(user)} title={`Edit ${user.email}`} style={{ cursor: 'pointer', font: 'inherit', width: 156, boxSizing: 'border-box', background: levelOf(user) === SENIOR_LEVELS.GM ? colourOf(user)[1] : '#fff', border: '1px solid #cbd5e1', borderTop: `4px solid ${colourOf(user)[0]}`, borderRadius: 10, padding: '0.55rem 0.6rem', textAlign: 'center', boxShadow: '0 2px 8px rgba(15,23,42,0.08)' }}>
      <div style={{ fontWeight: 800, fontSize: '0.85rem', color: '#0f172a', overflowWrap: 'anywhere' }}>{user.name || user.email}</div>
      <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#1d4ed8' }}>{roleOf(user)}</div>
      {levelOf(user) < SENIOR_LEVELS.GM && <div style={{ fontSize: '0.72rem', color: '#64748b' }}>{placeOf(user)}</div>}
      {roleSees(user) && <div style={{ ...tag, whiteSpace: 'normal', marginTop: 4, background: '#f0fdf4', color: '#15803d' }}>{roleSees(user)}</div>}
      {user.sectionAdmin && <div style={{ ...tag, marginTop: 4, background: '#fef2f2', color: '#b91c1c' }}>Section admin</div>}
      {(user.extraAccess || []).map(a => (
        <div key={`${a.section} ${a.subSection}`} style={{ ...tag, whiteSpace: 'normal', marginTop: 4, background: '#fffbeb', color: '#92400e' }}>+ {accessName(a)} (view only)</div>
      ))}
    </button>
  );
}

// Admins are not part of anyone's reporting line, so this box is fixed: it is not a particular person and cannot be edited here
function AdminBox() {
  return (
    <div style={{ width: 156, boxSizing: 'border-box', background: '#f8fafc', border: '1px solid #cbd5e1', borderTop: '4px solid #dc2626', borderRadius: 10, padding: '0.55rem 0.6rem', textAlign: 'center', boxShadow: '0 2px 8px rgba(15,23,42,0.08)' }}>
      <div style={{ fontWeight: 800, fontSize: '0.85rem', color: '#0f172a' }}>Administrator</div>
      <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#1d4ed8' }}>System Admin</div>
      <div style={{ ...tag, whiteSpace: 'normal', marginTop: 4, background: '#f0fdf4', color: '#15803d' }}>Full visibility, manages access</div>
    </div>
  );
}

// The admins of one business: a box per person, like the "Admin" box under each GM in the organisation diagram
function AdminsBox({ admins, onOpen }) {
  const [colour] = COLOURS[segmentOf(admins[0].section)] || ['#0f172a'];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {admins.map(u => (
        <button key={u.id} type="button" onClick={() => onOpen(u)} title={`Edit ${u.email}`} style={{ cursor: 'pointer', font: 'inherit', width: 156, boxSizing: 'border-box', background: '#fff', border: `1px dashed ${colour}`, borderRadius: 10, padding: '0.45rem 0.6rem', textAlign: 'center' }}>
          <div style={{ fontWeight: 800, fontSize: '0.82rem', color: '#0f172a', overflowWrap: 'anywhere' }}>{u.name || u.email}</div>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: colour }}>{segmentOf(u.section)} admin</div>
          {(u.extraAccess || []).map(a => (
            <div key={`${a.section} ${a.subSection}`} style={{ ...tag, whiteSpace: 'normal', marginTop: 4, background: '#fffbeb', color: '#92400e' }}>+ {accessName(a)} (view only)</div>
          ))}
        </button>
      ))}
    </div>
  );
}

// adminsFor: the section admins to draw under a GM (none for anyone else)
function Branch({ node, onOpen, adminsFor }) {
  // a big team of people with nobody under them goes in one column, so the chart does not grow very wide
  const stacked = node.children.length > 3 && node.children.every(c => !c.children.length);
  const admins = adminsFor.get(node.user.id);
  const children = node.children.length > 0 && <ul className={stacked ? 'stack' : undefined}>{node.children.map(c => <Branch key={c.user.id} node={c} onOpen={onOpen} adminsFor={adminsFor} />)}</ul>;
  return (
    <li>
      <Box user={node.user} onOpen={onOpen} />
      {admins ? <ul><li><AdminsBox admins={admins} onOpen={onOpen} />{children}</li></ul> : children}
    </li>
  );
}

// Which GM each section admin is drawn under; those of a business with no GM in the tree go directly under the Administrator
function placeAdmins(tree, sectionAdmins) {
  const adminsFor = new Map();
  const left = new Map();
  sectionAdmins.forEach(u => left.set(segmentOf(u.section), [...(left.get(segmentOf(u.section)) || []), u]));
  const walk = ({ user, children }) => {
    const segment = segmentOf(user.section);
    if (levelOf(user) === SENIOR_LEVELS.GM && left.has(segment)) { adminsFor.set(user.id, left.get(segment)); left.delete(segment); }
    children.forEach(walk);
  };
  tree.forEach(walk);
  return { adminsFor, loose: [...left.values()] };
}

// A wide organisation is shrunk to fit the screen (not below 60%, where names stop being readable; after that it scrolls)
function useFitToWidth() {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const fit = () => {
      const chart = ref.current;
      if (!chart) return;
      chart.style.zoom = 1;
      chart.style.zoom = Math.max(0.6, Math.min(1, chart.parentElement.clientWidth / chart.scrollWidth));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  });
  return ref;
}

export default function HierarchyTree({ users, onOpen }) {
  const chart = useFitToWidth();
  const { tree, notSet, sectionAdmins } = buildHierarchy(users);
  const { adminsFor, loose } = placeAdmins(tree, sectionAdmins);
  return (
    <>
      <section style={card}>
        <h2 style={heading}>Who reports to whom</h2>
        <p style={hint}>People see the proposals of everyone below them. Click a person to edit them.</p>
        <style>{chartCss}</style>
        {tree.length || loose.length ? (
          <div style={{ display: 'flex', justifyContent: 'safe center', paddingBottom: '0.5rem' }}>
            <ul className="org" ref={chart}>
              <li>
                <AdminBox />
                <ul>
                  {tree.map(n => <Branch key={n.user.id} node={n} onOpen={onOpen} adminsFor={adminsFor} />)}
                  {loose.map(admins => <li key={admins[0].id}><AdminsBox admins={admins} onOpen={onOpen} /></li>)}
                </ul>
              </li>
            </ul>
          </div>
        ) : <p style={hint}>No reporting lines yet.</p>}
      </section>
      {notSet.length > 0 && (
        <section style={{ ...card, borderColor: '#fde68a' }}>
          <h2 style={heading}>Not set ({notSet.length})</h2>
          <p style={hint}>These people have nobody above them and nobody below them, so nobody sees their proposals through the reporting line.</p>
          <ul style={list}>{notSet.map(u => <li key={u.id}><Person user={u} onOpen={onOpen} /></li>)}</ul>
        </section>
      )}
    </>
  );
}
