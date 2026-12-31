import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, BookMarked, BookOpen, Clock, Download, LogOut, Shield } from 'lucide-react';
import { api, getStoredToken } from './api/client';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { ThemeProvider } from './context/ThemeContext';
import { AuthScreen } from './components/auth/AuthScreen';
import { AdminModalTab, AdminUsersModal } from './components/common/AdminUsersModal';
import {
  BeforeInstallPromptEvent,
  ProfileModal,
} from './components/common/ProfileModal';
import { HelpManualModal } from './components/common/HelpManualModal';
import { SpotlightTourOverlay } from './components/common/SpotlightTourOverlay';
import { HelpTabKey } from './data/helpManual';
import { DesktopSidebar, MobileBottomNav } from './components/layout/AppNavigation';
import { SpaceSettingsModal } from './components/spaces/SpaceSettingsModal';
import { ActivityFeedModal } from './components/spaces/ActivityFeedModal';
import { SharedCalendarPage } from './components/calendar/SharedCalendarPage';
import { TodoAlarmModalHost } from './components/calendar/TodoAlarmModalHost';
import { SharedThoughtsPage } from './components/thoughts/SharedThoughtsPage';
import { ProjectJournal } from './pages/ProjectJournal';
import { NativeShareModal } from './components/common/NativeShareModal';
import { NativeForceUpdateGate } from './components/common/NativeForceUpdateGate';
import { FullScreenIntentUpdateBanner } from './components/common/FullScreenIntentUpdateBanner';
import { CollabSpace, MainNavTab, MyPendingJoinRequest, ProjectJumpFocusTarget, SpaceSelection } from './types/spaces';
import {
  consumePendingNativeOpenUrl,
  consumePendingNativeShare,
  installNativeBackButtonHandler,
  NativeSharePayload,
} from './utils/nativeBridge';

const ACTIVE_TAB_KEY = 'pj_active_tab';
const ACTIVE_SPACE_KEY = 'pj_active_space_id';
const LAST_INDIVIDUAL_SPACE_KEY = 'pj_last_individual_space_id';
const SIDEBAR_COLLAPSED_KEY = 'pj_sidebar_collapsed';

const AppShell: React.FC = () => {
  const { user, isLoading, isSessionSynced, logout, updatePreferences } = useAuth();
  const { L, language, setLanguage } = useLanguage();

  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('invite');
    } catch {
      return null;
    }
  });

  const [pendingSpaceInviteToken, setPendingSpaceInviteToken] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('spaceInvite');
    } catch {
      return null;
    }
  });

  const [initialProjectId, setInitialProjectId] = useState<number | null>(() => {
    try {
      const raw = new URLSearchParams(window.location.search).get('project');
      const parsed = raw ? Number(raw) : NaN;
      return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    } catch {
      return null;
    }
  });
  const [initialProjectFocus, setInitialProjectFocus] = useState<ProjectJumpFocusTarget | null>(null);

  const [activeTab, setActiveTabState] = useState<MainNavTab>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlTab = params.get('tab');
      if (urlTab === 'calendar' || urlTab === 'thoughts' || urlTab === 'mindmap') {
        return urlTab;
      }
      if (params.get('spaceInvite')) return 'calendar';
      const saved = localStorage.getItem(ACTIVE_TAB_KEY);
      if (saved === 'calendar' || saved === 'thoughts' || saved === 'mindmap') return saved;
    } catch {}
    return 'mindmap';
  });

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  const [spaces, setSpaces] = useState<CollabSpace[]>([]);
  const [myPendingJoinRequests, setMyPendingJoinRequests] = useState<MyPendingJoinRequest[]>([]);
  const [spaceSelection, setSpaceSelectionState] = useState<SpaceSelection | null>(() => {
    try {
      const urlSpace = Number(new URLSearchParams(window.location.search).get('space'));
      if (Number.isFinite(urlSpace) && urlSpace > 0) return urlSpace;
    } catch {}
    return 'all';
  });
  const [lastIndividualSpaceId, setLastIndividualSpaceId] = useState<number | null>(() => {
    try {
      const saved = Number(localStorage.getItem(LAST_INDIVIDUAL_SPACE_KEY));
      if (Number.isFinite(saved) && saved > 0) return saved;
      const savedActive = Number(localStorage.getItem(ACTIVE_SPACE_KEY));
      if (Number.isFinite(savedActive) && savedActive > 0) return savedActive;
    } catch {}
    return null;
  });

  // Bidirectional jump focus targets (Calendar <-> Thoughts <-> Activity Feed <-> Push)
  const [calendarFocusEventId, setCalendarFocusEventId] = useState<number | null>(() => {
    try {
      const raw = Number(new URLSearchParams(window.location.search).get('event'));
      return Number.isFinite(raw) && raw > 0 ? raw : null;
    } catch {
      return null;
    }
  });
  const [calendarFocusDate, setCalendarFocusDate] = useState<string | null>(() => {
    try {
      const raw = new URLSearchParams(window.location.search).get('date');
      return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
    } catch {
      return null;
    }
  });
  const [calendarFocusSpaceId, setCalendarFocusSpaceId] = useState<number | null>(null);
  const [thoughtFocusId, setThoughtFocusId] = useState<number | null>(() => {
    try {
      const raw = Number(new URLSearchParams(window.location.search).get('thought'));
      return Number.isFinite(raw) && raw > 0 ? raw : null;
    } catch {
      return null;
    }
  });
  const [thoughtFocusSpaceId, setThoughtFocusSpaceId] = useState<number | null>(null);

  // SSE realtime tick
  const [realtimeTick, setRealtimeTick] = useState(0);

  // Modals & Help/Tour
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [activeTourKey, setActiveTourKey] = useState<HelpTabKey | null>(null);
  const dismissedToursRef = useRef<Set<string>>(new Set());
  const [isAdminUsersOpen, setIsAdminUsersOpen] = useState(false);
  const [adminModalTab, setAdminModalTab] = useState<AdminModalTab>('users');
  const [spaceModalMode, setSpaceModalMode] = useState<'create' | 'edit' | null>(null);
  const [spaceModalTarget, setSpaceModalTarget] = useState<CollabSpace | null>(null);
  const [activityFeedOpen, setActivityFeedOpen] = useState(false);
  const [spaceJoinBanner, setSpaceJoinBanner] = useState('');

  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [nativeSharePayload, setNativeSharePayload] = useState<NativeSharePayload | null>(null);

  const setActiveTab = useCallback((tab: MainNavTab) => {
    setActiveTabState(tab);
    try {
      localStorage.setItem(ACTIVE_TAB_KEY, tab);
    } catch {}
  }, []);

  const handleSelectNavTab = useCallback(
    (tab: MainNavTab) => {
      if (tab === 'calendar' && activeTab !== 'calendar' && spaces.length >= 2) {
        setSpaceSelectionState('all');
        try {
          localStorage.setItem(ACTIVE_SPACE_KEY, 'all');
        } catch {}
      }
      setActiveTab(tab);
    },
    [activeTab, spaces.length, setActiveTab]
  );

  const setActiveSpaceId = useCallback((selection: SpaceSelection | null) => {
    setSpaceSelectionState(selection);
    try {
      if (selection === 'all') {
        localStorage.setItem(ACTIVE_SPACE_KEY, 'all');
      } else if (selection && selection > 0) {
        localStorage.setItem(ACTIVE_SPACE_KEY, String(selection));
        localStorage.setItem(LAST_INDIVIDUAL_SPACE_KEY, String(selection));
      } else {
        localStorage.removeItem(ACTIVE_SPACE_KEY);
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (typeof spaceSelection === 'number' && spaceSelection > 0) {
      setLastIndividualSpaceId(spaceSelection);
      try {
        localStorage.setItem(LAST_INDIVIDUAL_SPACE_KEY, String(spaceSelection));
      } catch {}
    }
  }, [spaceSelection]);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {}
      return next;
    });
  }, []);

  // Clean URL params after initial capture
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const keys = ['invite', 'spaceInvite', 'project', 'tab', 'space', 'event', 'thought', 'date'];
      let changed = false;
      for (const k of keys) {
        if (url.searchParams.has(k)) {
          url.searchParams.delete(k);
          changed = true;
        }
      }
      if (changed) {
        window.history.replaceState({ ...(window.history.state || {}) }, '', url.pathname + url.search);
      }
    } catch {}
  }, []);

  // Load spaces whenever logged in
  const loadSpaces = useCallback(
    async (preferSpaceId?: number) => {
      if (!user) return;
      try {
        const res = await api.get<{
          spaces: CollabSpace[];
          my_pending_join_requests?: MyPendingJoinRequest[];
        }>('/spaces');
        const list = res.spaces || [];
        setSpaces(list);
        setMyPendingJoinRequests(res.my_pending_join_requests || []);
        setSpaceSelectionState((cur) => {
          if (preferSpaceId && list.some((s) => s.id === preferSpaceId)) {
            try {
              localStorage.setItem(ACTIVE_SPACE_KEY, String(preferSpaceId));
            } catch {}
            return preferSpaceId;
          }
          if (cur === 'all') {
            if (list.length >= 2) {
              try {
                localStorage.setItem(ACTIVE_SPACE_KEY, 'all');
              } catch {}
              return 'all';
            }
            const single = list[0]?.id ?? null;
            if (single) {
              try {
                localStorage.setItem(ACTIVE_SPACE_KEY, String(single));
              } catch {}
            }
            return single;
          }
          if (typeof cur === 'number' && list.some((s) => s.id === cur)) {
            try {
              localStorage.setItem(ACTIVE_SPACE_KEY, String(cur));
            } catch {}
            return cur;
          }
          if (list.length >= 2) {
            try {
              localStorage.setItem(ACTIVE_SPACE_KEY, 'all');
            } catch {}
            return 'all';
          }
          const fallback = list[0]?.id ?? null;
          if (fallback) {
            try {
              localStorage.setItem(ACTIVE_SPACE_KEY, String(fallback));
            } catch {}
          }
          return fallback;
        });
      } catch {
        // ignore transient error
      }
    },
    [user?.id]
  );

  useEffect(() => {
    if (user) {
      void loadSpaces();
    } else {
      setSpaces([]);
    }
  }, [user?.id, loadSpaces]);

  // Handle pending Space Invite Token right after login
  useEffect(() => {
    if (!user || !pendingSpaceInviteToken) return;
    let active = true;
    const joinSpace = async () => {
      try {
        const res = await api.post<{
          spaceId: number;
          name: string;
          pendingApproval?: boolean;
          alreadyPending?: boolean;
        }>(`/spaces/join/${encodeURIComponent(pendingSpaceInviteToken)}`);
        if (!active) return;
        setPendingSpaceInviteToken(null);
        if (res.pendingApproval) {
          await loadSpaces();
          setSpaceJoinBanner(
            res.alreadyPending
              ? L(
                  `'${res.name}' 스페이스 참여 요청이 이미 방장 승인 대기 중입니다.`,
                  `「${res.name}」への参加申請はすでにオーナー承認待ちです。`,
                  `Your join request for '${res.name}' is already awaiting owner approval.`
                )
              : L(
                  `'${res.name}' 스페이스 참여 요청을 보냈습니다! 스페이스 방장이 승인하면 공유 스페이스에 합류됩니다.`,
                  `「${res.name}」への参加申請を送信しました！オーナー承認後に共有スペースへ参加します。`,
                  `Join request sent for '${res.name}'! You will join the shared space once the owner approves.`
                )
          );
          window.setTimeout(() => setSpaceJoinBanner(''), 6000);
          return;
        }
        await loadSpaces(res.spaceId);
        setActiveTab('calendar');
        setSpaceJoinBanner(
          L(
            `'${res.name}' 공유 스페이스에 참여했습니다!`,
            `「${res.name}」共有スペースに参加しました！`,
            `Joined shared space '${res.name}'!`
          )
        );
        window.setTimeout(() => setSpaceJoinBanner(''), 4000);
      } catch (err: any) {
        if (!active) return;
        setPendingSpaceInviteToken(null);
        setSpaceJoinBanner(err.message || L('스페이스 초대에 실패했습니다.', '招待の参加に失敗しました。', 'Invite failed.'));
        window.setTimeout(() => setSpaceJoinBanner(''), 4000);
      }
    };
    void joinSpace();
    return () => {
      active = false;
    };
  }, [user?.id, pendingSpaceInviteToken, loadSpaces, setActiveTab, L]);

  const isAllSpacesMode = spaceSelection === 'all' && spaces.length >= 2;
  const activeSpace = useMemo(() => {
    if (isAllSpacesMode) return null;
    if (typeof spaceSelection === 'number') {
      const found = spaces.find((s) => s.id === spaceSelection);
      if (found) return found;
    }
    return spaces[0] || null;
  }, [spaces, spaceSelection, isAllSpacesMode]);

  const defaultWriteSpace = useMemo(() => {
    if (activeSpace) return activeSpace;
    if (lastIndividualSpaceId) {
      const found = spaces.find((s) => s.id === lastIndividualSpaceId);
      if (found) return found;
    }
    return spaces.find((s) => s.is_personal) || spaces[0] || null;
  }, [activeSpace, lastIndividualSpaceId, spaces]);

  const spacesKey = useMemo(() => spaces.map((s) => s.id).join(','), [spaces]);

  // Subscribe to SSE realtime stream for the active space (or all member spaces)
  useEffect(() => {
    if (!user) return;
    if (!isAllSpacesMode && !activeSpace?.id) return;
    if (isAllSpacesMode && spaces.length === 0) return;
    const token = getStoredToken();
    if (!token) return;

    const streamUrl = isAllSpacesMode
      ? `/api/spaces/all/stream?token=${encodeURIComponent(token)}`
      : `/api/spaces/${activeSpace!.id}/stream?token=${encodeURIComponent(token)}`;

    const es = new EventSource(streamUrl);
    const onSpaceUpdate = () => {
      setRealtimeTick((t) => t + 1);
      void loadSpaces();
      window.dispatchEvent(new CustomEvent('pj-space-todo-refresh'));
    };
    const onTodoAlarmDue = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data);
        window.dispatchEvent(new CustomEvent('pj-todo-alarm-due', { detail: parsed }));
      } catch {
        // ignore malformed payload
      }
    };
    es.addEventListener('space_update', onSpaceUpdate);
    es.addEventListener('todo_alarm_due', onTodoAlarmDue);

    const onWindowFocus = () => {
      setRealtimeTick((t) => t + 1);
      void loadSpaces();
    };
    window.addEventListener('focus', onWindowFocus);

    return () => {
      es.removeEventListener('space_update', onSpaceUpdate);
      es.removeEventListener('todo_alarm_due', onTodoAlarmDue);
      es.close();
      window.removeEventListener('focus', onWindowFocus);
    };
  }, [user?.id, isAllSpacesMode, activeSpace?.id, spacesKey, loadSpaces]);

  // PWA Install Prompt
  useEffect(() => {
    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => setDeferredInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  // Unified zero-reload SPA jump for Service Worker push clicks, Android FCM taps, and TodoAlarmActivity deep links
  const navigateFromInternalUrl = useCallback(
    (rawUrl: string): boolean => {
      if (!rawUrl) return false;
      try {
        const parsedUrl = new URL(rawUrl, window.location.origin);
        const pid = Number(parsedUrl.searchParams.get('project'));
        const tab = parsedUrl.searchParams.get('tab');
        const space = Number(parsedUrl.searchParams.get('space'));
        const evId = Number(parsedUrl.searchParams.get('event'));
        const thId = Number(parsedUrl.searchParams.get('thought'));
        const focusDate = parsedUrl.searchParams.get('date');

        if (tab === 'calendar' || tab === 'thoughts') {
          setActiveTab(tab);
          if (Number.isFinite(space) && space > 0) setActiveSpaceId(space);
          if (focusDate && /^\d{4}-\d{2}-\d{2}$/.test(focusDate)) setCalendarFocusDate(focusDate);
          if (Number.isFinite(evId) && evId > 0) setCalendarFocusEventId(evId);
          if (Number.isFinite(thId) && thId > 0) setThoughtFocusId(thId);
          return true;
        }
        if (Number.isFinite(pid) && pid > 0) {
          setActiveTab('mindmap');
          setInitialProjectId(pid);
          return true;
        }
        if (parsedUrl.pathname === '/' && !parsedUrl.search) {
          return true;
        }
      } catch {
        // ignore invalid url
      }
      return false;
    },
    [setActiveTab, setActiveSpaceId]
  );

  // Service Worker + Native Android Zero-Reload Push/Alarm Navigation
  useEffect(() => {
    const onNativeNavigate = (ev: Event) => {
      const detail = (ev as CustomEvent<{ url?: string }>).detail;
      if (detail?.url && navigateFromInternalUrl(detail.url)) {
        ev.preventDefault();
      }
    };
    window.addEventListener('pj-native-navigate', onNativeNavigate);

    void consumePendingNativeOpenUrl().then((pendingUrl) => {
      if (pendingUrl) {
        navigateFromInternalUrl(pendingUrl);
      }
    });

    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'MINDMAP_OPEN_PROJECT' && event.data?.url) {
        navigateFromInternalUrl(String(event.data.url));
      }
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }

    return () => {
      window.removeEventListener('pj-native-navigate', onNativeNavigate);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
    };
  }, [navigateFromInternalUrl]);

  // Android Hardware Back Button (Modal -> Project Detail -> Double-tap Exit Toast)
  useEffect(() => {
    return installNativeBackButtonHandler({
      getExitToastMessage: () =>
        L(
          '한 번 더 누르면 MindSync가 종료됩니다.',
          'もう一度押すとMindSyncを終了します。',
          'Press back again to exit MindSync.'
        ),
    });
  }, [L]);

  // Android Share Target (ACTION_SEND / ACTION_SEND_MULTIPLE)
  useEffect(() => {
    if (!user) return;
    const onNativeShare = (ev: Event) => {
      const detail = (ev as CustomEvent<NativeSharePayload>).detail;
      if (detail) setNativeSharePayload(detail);
    };
    window.addEventListener('pj-native-share-received', onNativeShare);

    void consumePendingNativeShare().then((pending) => {
      if (pending) setNativeSharePayload(pending);
    });

    return () => {
      window.removeEventListener('pj-native-share-received', onNativeShare);
    };
  }, [user]);

  const handleInstallPwa = useCallback(async (): Promise<boolean> => {
    if (!deferredInstallPrompt) return false;
    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredInstallPrompt(null);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [deferredInstallPrompt]);

  const handleConsumePendingInvite = useCallback(() => setPendingInviteToken(null), []);
  const handleConsumeInitialProjectId = useCallback(() => {
    setInitialProjectId(null);
    setInitialProjectFocus(null);
  }, []);
  const handleConsumeCalendarFocus = useCallback(() => {
    setCalendarFocusEventId(null);
    setCalendarFocusDate(null);
    setCalendarFocusSpaceId(null);
  }, []);
  const handleConsumeThoughtFocus = useCallback(() => {
    setThoughtFocusId(null);
    setThoughtFocusSpaceId(null);
  }, []);

  const handleJumpToCalendarEvent = useCallback(
    (eventId: number, startDate?: string, spaceId?: number) => {
      if (startDate) setCalendarFocusDate(startDate);
      if (spaceId) setCalendarFocusSpaceId(spaceId);
      setCalendarFocusEventId(eventId);
      setActiveTab('calendar');
    },
    [setActiveTab]
  );

  const handleJumpToSpaceEvent = useCallback(
    (spaceId: number, eventId: number, startDate?: string) => {
      setActiveSpaceId(spaceId);
      if (startDate) setCalendarFocusDate(startDate);
      setCalendarFocusSpaceId(spaceId);
      setCalendarFocusEventId(eventId);
      setActiveTab('calendar');
    },
    [setActiveSpaceId, setActiveTab]
  );

  const handleJumpToThought = useCallback(
    (thoughtId: number, spaceId?: number) => {
      if (spaceId) setThoughtFocusSpaceId(spaceId);
      setThoughtFocusId(thoughtId);
      setActiveTab('thoughts');
    },
    [setActiveTab]
  );

  const handleJumpToSpaceThought = useCallback(
    (spaceId: number, thoughtId: number) => {
      setActiveSpaceId(spaceId);
      setThoughtFocusSpaceId(spaceId);
      setThoughtFocusId(thoughtId);
      setActiveTab('thoughts');
    },
    [setActiveSpaceId, setActiveTab]
  );

  const handleJumpToMindmapProject = useCallback(
    (projectId: number, focusTarget?: ProjectJumpFocusTarget) => {
      setInitialProjectId(projectId);
      setInitialProjectFocus(focusTarget ?? null);
      setActiveTab('mindmap');
    },
    [setActiveTab]
  );

  const handleJumpToLinkedSpace = useCallback(
    (spaceId: number) => {
      setActiveSpaceId(spaceId);
      setActiveTab('calendar');
      void loadSpaces(spaceId);
    },
    [setActiveSpaceId, setActiveTab, loadSpaces]
  );

  const liveSpaceModalTarget = useMemo(() => {
    if (!spaceModalTarget) return null;
    return spaces.find((s) => s.id === spaceModalTarget.id) || spaceModalTarget;
  }, [spaces, spaceModalTarget]);

  // Reset local tour dismissal cache when switching accounts
  useEffect(() => {
    dismissedToursRef.current = new Set();
    setActiveTourKey(null);
  }, [user?.id]);

  // Auto-launch interactive spotlight tour once per unseen main tab (non-intrusive)
  useEffect(() => {
    if (!user || isLoading || !isSessionSynced) return;
    if (activeTourKey) return;

    const tabKey = activeTab;
    const completed = user.completedTours || [];
    if (completed.includes(tabKey) || dismissedToursRef.current.has(tabKey)) return;

    if (
      pendingInviteToken ||
      pendingSpaceInviteToken ||
      isHelpOpen ||
      isProfileOpen ||
      isAdminUsersOpen ||
      Boolean(spaceModalMode) ||
      activityFeedOpen
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      if (document.querySelector('[data-modal-body="true"]')) return;
      setActiveTourKey(tabKey);
    }, 550);

    return () => window.clearTimeout(timer);
  }, [
    user,
    isLoading,
    isSessionSynced,
    activeTab,
    activeTourKey,
    pendingInviteToken,
    pendingSpaceInviteToken,
    isHelpOpen,
    isProfileOpen,
    isAdminUsersOpen,
    spaceModalMode,
    activityFeedOpen,
  ]);

  const handleStartTour = useCallback((tourKey: HelpTabKey) => {
    window.setTimeout(() => {
      setActiveTourKey(tourKey);
    }, 80);
  }, []);

  const handleFinishTour = useCallback(
    (tourKey: HelpTabKey) => {
      dismissedToursRef.current.add(tourKey);
      setActiveTourKey(null);
      if (!user) return;
      const completed = user.completedTours || [];
      if (!completed.includes(tourKey)) {
        void updatePreferences({ completeTour: tourKey }).catch(() => {
          // ignore transient network error; local ref still avoids loop in this session
        });
      }
    },
    [user, updatePreferences]
  );

  const totalUnread = useMemo(() => spaces.reduce((sum, s) => sum + (s.unread_count || 0), 0), [spaces]);
  const totalProposed = useMemo(() => spaces.reduce((sum, s) => sum + (s.proposed_event_count || 0), 0), [spaces]);

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="min-h-dvh bg-ivory-100 flex items-center justify-center text-xs font-bold text-charcoal-500"
      >
        {L('워크스페이스 불러오는 중…', '読み込み中…', 'Loading workspace…')}
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        pendingInviteToken={pendingInviteToken}
        pendingSpaceInviteToken={pendingSpaceInviteToken}
      />
    );
  }

  return (
    <div className="min-h-dvh bg-ivory-100 flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:px-3 focus:py-2 focus:rounded-lg focus:bg-forest-700 focus:text-white focus:text-xs focus:font-bold focus:shadow-ms-menu"
      >
        {L('본문으로 바로가기', 'メインコンテンツへスキップ', 'Skip to main content')}
      </a>

      {/* Top Navbar */}
      <header className="sticky top-0 z-30 bg-white border-b border-ivory-300">
        <div className="px-3 sm:px-5 h-[52px] flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-forest-700 text-white flex items-center justify-center shrink-0 shadow-ms-brand">
              <BookMarked className="w-4 h-4" />
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <span className="hidden md:inline font-display font-bold text-sm tracking-[-0.025em] text-charcoal-900 shrink-0">
                MindSync
              </span>
              <span className="hidden md:inline h-3.5 w-px bg-ivory-300 shrink-0" aria-hidden="true" />
              <span className="font-display font-semibold text-sm tracking-[-0.015em] text-charcoal-800 truncate">
                {activeTab === 'calendar'
                  ? L('공유 캘린더', '共有カレンダー', 'Shared Calendar')
                  : activeTab === 'thoughts'
                    ? L('공유 메모장', '共有メモ帳', 'Shared Thought Pad')
                    : L('프로젝트 마인드맵', 'プロジェクトマインドマップ', 'Project Mindmap')}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <div
              data-tour="common-lang-switcher"
              className="hidden sm:flex items-center bg-ivory-200/80 rounded-lg p-0.5 text-[11px] font-semibold"
            >
              {(['ko', 'ja', 'en'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setLanguage(lang)}
                  className={`px-2 py-0.5 rounded-md transition-colors ${
                    language === lang
                      ? 'bg-white text-charcoal-900 shadow-ms-pill'
                      : 'text-charcoal-500 hover:text-charcoal-900'
                  }`}
                >
                  {lang === 'ko' ? '한국어' : lang === 'ja' ? '日本語' : 'EN'}
                </button>
              ))}
            </div>

            <button
              type="button"
              data-tour="common-help-btn"
              onClick={() => setIsHelpOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-charcoal-600 hover:text-forest-800 hover:bg-ivory-200/80 text-xs font-semibold transition-colors cursor-pointer"
              title={L('사용 설명서 · 스포트라이트 투어', '使い方ガイド・ツアー', 'User Guide & Spotlight Tour')}
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0 text-forest-700" />
              <span>{L('사용법', '使い方', 'Guide')}</span>
            </button>

            {deferredInstallPrompt && (
              <button
                type="button"
                onClick={() => void handleInstallPwa()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-forest-700 hover:bg-forest-800 text-white text-[11px] font-semibold transition-colors shadow-xs"
                title={L('PWA 앱 설치', 'アプリをインストール', 'Install PWA')}
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{L('앱 설치', 'インストール', 'Install')}</span>
              </button>
            )}

            {user.role === 'ADMIN' && (
              <button
                type="button"
                onClick={() => {
                  setAdminModalTab('users');
                  setIsAdminUsersOpen(true);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold-100 hover:bg-gold-200 text-gold-800 border border-gold-300 text-xs font-semibold transition-colors"
                title={L('관리자 · 회원 관리 및 NYGC 시프트 연동', '管理者 · 会員管理・NYGCシフト連携', 'Admin · Users & Shift Sync')}
              >
                <Shield className="w-3.5 h-3.5 shrink-0 text-gold-600" />
                <span className="hidden sm:inline">{L('관리자', '管理者', 'Admin')}</span>
              </button>
            )}

            <span className="hidden sm:inline h-4 w-px bg-ivory-300 mx-0.5" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setIsProfileOpen(true)}
              aria-label={L('푸시 알림 및 설정', '通知・設定', 'Notifications & Settings')}
              className={`ms-press p-1.5 rounded-lg ${
                user.pushEnabled !== false
                  ? 'text-forest-700 hover:bg-forest-50'
                  : 'text-charcoal-400 hover:text-charcoal-700 hover:bg-ivory-200/80'
              }`}
              title={L('푸시 알림 및 설정', '通知・設定', 'Notifications & Settings')}
            >
              <Bell className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-tour="common-profile-btn"
              onClick={() => setIsProfileOpen(true)}
              aria-label={L('프로필 및 환경 설정', 'プロフィールと設定', 'Profile & Preferences')}
              className="ms-press inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-lg hover:bg-ivory-200/80 text-charcoal-900 border border-ivory-300 bg-white text-xs font-semibold max-w-[152px]"
              title={L('프로필 · 글자 크기 · 푸시 설정', 'プロフィール・文字サイズ・通知設定', 'Profile & Preferences')}
            >
              <span aria-hidden="true" className="w-5 h-5 rounded-md bg-forest-100 text-forest-800 font-display font-bold text-[11px] flex items-center justify-center shrink-0">
                {(user.name || 'U').slice(0, 1).toUpperCase()}
              </span>
              <span className="truncate">{user.name}</span>
            </button>

            <button
              type="button"
              onClick={logout}
              aria-label={L('로그아웃', 'ログアウト', 'Sign Out')}
              className="ms-press p-1.5 rounded-lg text-charcoal-500 hover:text-rose-700 hover:bg-rose-50"
              title={L('로그아웃', 'ログアウト', 'Sign Out')}
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Post-APK-Update Full-Screen Alarm Permission Recovery Banner (Android 14+) */}
      <FullScreenIntentUpdateBanner />

      {/* Space Invite Join Banner */}
      {spaceJoinBanner && (
        <div className="bg-forest-700 text-white text-xs font-semibold text-center py-2 px-4">
          {spaceJoinBanner}
        </div>
      )}

      {/* Pending Owner-Approval Banner */}
      {myPendingJoinRequests.length > 0 && activeTab !== 'mindmap' && (
        <div className="bg-sky-50 border-b border-sky-200 text-sky-950 text-xs font-semibold py-1.5 px-4 flex items-center justify-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-sky-700 shrink-0" />
          <span>
            {L(
              `방장 승인 대기 중인 초대 ${myPendingJoinRequests.length}건: ${myPendingJoinRequests.map((r) => r.space_name || r.project_title).join(', ')}`,
              `オーナー承認待ちの招待 ${myPendingJoinRequests.length}件: ${myPendingJoinRequests.map((r) => r.space_name || r.project_title).join('・')}`,
              `${myPendingJoinRequests.length} invite(s) pending owner approval: ${myPendingJoinRequests.map((r) => r.space_name || r.project_title).join(', ')}`
            )}
          </span>
        </div>
      )}

      {/* Body: PC Left Sidebar + Main Workspace */}
      <div className="flex-1 flex min-w-0">
        <DesktopSidebar
          activeTab={activeTab}
          onSelectTab={handleSelectNavTab}
          collapsed={sidebarCollapsed}
          onToggleCollapse={toggleSidebar}
          spaces={spaces}
          activeSpaceSelection={isAllSpacesMode ? 'all' : activeSpace?.id ?? null}
          onSelectSpace={(sid) => setActiveSpaceId(sid)}
          onOpenCreateSpace={() => {
            setSpaceModalTarget(null);
            setSpaceModalMode('create');
          }}
          onOpenSpaceSettings={(sp) => {
            setSpaceModalTarget(sp);
            setSpaceModalMode('edit');
          }}
        />

        <main
          id="main-content"
          tabIndex={-1}
          className={`flex-1 min-w-0 w-full px-2 sm:px-3 lg:px-5 py-3 lg:py-4 pb-20 lg:pb-6 focus:outline-none ${
            activeTab === 'mindmap' ? 'max-w-7xl mx-auto' : ''
          }`}
        >
          {activeTab === 'mindmap' && (
            <ProjectJournal
              pendingInviteToken={pendingInviteToken}
              onConsumePendingInvite={handleConsumePendingInvite}
              initialProjectId={initialProjectId}
              initialProjectFocus={initialProjectFocus}
              onConsumeInitialProjectId={handleConsumeInitialProjectId}
              spaces={spaces}
              activeSpaceId={activeSpace?.id ?? defaultWriteSpace?.id ?? null}
              onJumpToSpaceThought={handleJumpToSpaceThought}
              onJumpToSpaceEvent={handleJumpToSpaceEvent}
              onJumpToLinkedSpace={handleJumpToLinkedSpace}
              onSpacesNeedRefresh={() => void loadSpaces()}
              realtimeTick={realtimeTick}
            />
          )}

          {activeTab === 'calendar' && (
            <SharedCalendarPage
              spaces={spaces}
              activeSpace={activeSpace}
              isAllSpaces={isAllSpacesMode}
              defaultWriteSpace={defaultWriteSpace}
              onSelectSpace={(sid) => setActiveSpaceId(sid)}
              onOpenCreateSpace={() => {
                setSpaceModalTarget(null);
                setSpaceModalMode('create');
              }}
              onOpenSpaceSettings={(sp) => {
                setSpaceModalTarget(sp);
                setSpaceModalMode('edit');
              }}
              onOpenActivityFeed={() => setActivityFeedOpen(true)}
              onJumpToThought={handleJumpToThought}
              onJumpToMindmapProject={handleJumpToMindmapProject}
              onSpacesNeedRefresh={() => void loadSpaces()}
              realtimeTick={realtimeTick}
              initialFocusEventId={calendarFocusEventId}
              initialFocusDate={calendarFocusDate}
              initialFocusSpaceId={calendarFocusSpaceId}
              onConsumeInitialFocus={handleConsumeCalendarFocus}
            />
          )}

          {activeTab === 'thoughts' && (
            <SharedThoughtsPage
              spaces={spaces}
              activeSpace={activeSpace}
              isAllSpaces={isAllSpacesMode}
              defaultWriteSpace={defaultWriteSpace}
              onSelectSpace={(sid) => setActiveSpaceId(sid)}
              onOpenCreateSpace={() => {
                setSpaceModalTarget(null);
                setSpaceModalMode('create');
              }}
              onOpenSpaceSettings={(sp) => {
                setSpaceModalTarget(sp);
                setSpaceModalMode('edit');
              }}
              onOpenActivityFeed={() => setActivityFeedOpen(true)}
              onJumpToCalendarEvent={handleJumpToCalendarEvent}
              onJumpToMindmapProject={handleJumpToMindmapProject}
              onSpacesNeedRefresh={() => void loadSpaces()}
              realtimeTick={realtimeTick}
              initialFocusThoughtId={thoughtFocusId}
              initialFocusSpaceId={thoughtFocusSpaceId}
              onConsumeInitialFocus={handleConsumeThoughtFocus}
            />
          )}
        </main>
      </div>

      {/* Tablet / Mobile Fixed Bottom Quick-Access Panel */}
      <MobileBottomNav
        activeTab={activeTab}
        onSelectTab={handleSelectNavTab}
        unreadCount={totalUnread}
        proposedCount={totalProposed}
      />

      {/* Global Modals */}
      <ProfileModal
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
        deferredInstallPrompt={deferredInstallPrompt}
        onInstallPwa={handleInstallPwa}
        onOpenAdminUsers={() => {
          setIsProfileOpen(false);
          setAdminModalTab('users');
          setIsAdminUsersOpen(true);
        }}
        onOpenAdminShiftSync={() => {
          setIsProfileOpen(false);
          setAdminModalTab('shift-sync');
          setIsAdminUsersOpen(true);
        }}
      />

      <AdminUsersModal
        isOpen={isAdminUsersOpen}
        onClose={() => setIsAdminUsersOpen(false)}
        initialTab={adminModalTab}
        onShiftSyncChanged={() => setRealtimeTick((t) => t + 1)}
      />

      <SpaceSettingsModal
        isOpen={Boolean(spaceModalMode)}
        onClose={() => setSpaceModalMode(null)}
        mode={spaceModalMode || 'create'}
        space={liveSpaceModalTarget}
        onJumpToLinkedProject={handleJumpToMindmapProject}
        onSaved={async (sid) => {
          await loadSpaces(sid);
          setRealtimeTick((t) => t + 1);
          if (spaceModalMode === 'create' && sid && activeTab === 'mindmap') {
            setActiveTab('calendar');
          }
        }}
        onDeleted={async () => {
          setActiveSpaceId(null);
          await loadSpaces();
          setRealtimeTick((t) => t + 1);
        }}
      />

      <ActivityFeedModal
        isOpen={activityFeedOpen}
        onClose={() => setActivityFeedOpen(false)}
        space={activeSpace}
        spaces={spaces}
        isAllSpaces={isAllSpacesMode}
        onJumpToEvent={(eventId, startDate, spaceId) => handleJumpToCalendarEvent(eventId, startDate, spaceId)}
        onJumpToThought={(thoughtId, spaceId) => handleJumpToThought(thoughtId, spaceId)}
        onMarkedRead={() => void loadSpaces()}
      />

      <HelpManualModal
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
        currentTab={activeTab}
        onStartTour={handleStartTour}
      />

      <SpotlightTourOverlay
        isOpen={Boolean(activeTourKey)}
        tourKey={activeTourKey}
        onFinish={handleFinishTour}
      />

      <TodoAlarmModalHost
        onJumpToEvent={(spaceId, eventId, occurrenceDate) =>
          handleJumpToSpaceEvent(spaceId, eventId, occurrenceDate)
        }
        onMutated={() => {
          setRealtimeTick((t) => t + 1);
          void loadSpaces();
        }}
      />

      <NativeShareModal
        payload={nativeSharePayload}
        spaces={spaces}
        defaultSpaceId={activeSpace?.id ?? lastIndividualSpaceId ?? spaces[0]?.id ?? null}
        onClose={() => setNativeSharePayload(null)}
        onSavedToThoughts={(spaceId) => {
          setActiveSpaceId(spaceId);
          setActiveTab('thoughts');
          setRealtimeTick((t) => t + 1);
          void loadSpaces();
        }}
        onSavedToInbox={() => {
          setActiveTab('mindmap');
          setRealtimeTick((t) => t + 1);
        }}
      />
    </div>
  );
};

export function App() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <NativeForceUpdateGate>
          <AuthProvider>
            <AppShell />
          </AuthProvider>
        </NativeForceUpdateGate>
      </LanguageProvider>
    </ThemeProvider>
  );
}

export default App;
