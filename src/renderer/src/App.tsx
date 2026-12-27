import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type {
  BatchImportPdfsResult,
  CourseFolder,
  HighlightRect,
  NotebookDoc,
  NotebookSummary,
  PdfAnnotationDoc,
  RecentFileEntry,
  StorageMode,
  UpdateStatus,
  VaultInfo
} from '@shared/types'
import { useNoteStore } from './store/useNoteStore'
import { ArcSidebar } from './components/ArcSidebar'
import { ConfirmDialog } from './components/ConfirmDialog'
import { WelcomeView } from './components/WelcomeView'
import { Toolbar } from './components/Toolbar'
import type { SettingsTab } from './components/SettingsModal'
import { buildCheatSheetTemplateHtml, type NoteTemplateKind } from './utils/noteTemplates'
import { matchesShortcut } from './utils/shortcuts'

const PdfWorkspace = React.lazy(() =>
  import('./components/PdfWorkspace').then((m) => ({ default: m.PdfWorkspace }))
)
const GlobalNotePanel = React.lazy(() =>
  import('./components/GlobalNotePanel').then((m) => ({ default: m.GlobalNotePanel }))
)
const SettingsModal = React.lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
)
const OnboardingModal = React.lazy(() =>
  import('./components/OnboardingModal').then((m) => ({ default: m.OnboardingModal }))
)
const CommandPalette = React.lazy(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
)

interface SavedSession {
  openPdfPaths: string[]
  activePdfPath: string | null
  activePage: number
  scale: number
  openNotebookIds: string[]
  activeNotebookId: string | null
  viewKind: 'library' | 'pdf' | 'notebook'
  libraryNav: string
  globalNoteOpen: boolean
}

const SESSION_STORAGE_KEY = 'knote_session_v1'

export default function App() {
  const {
    isLoaded,
    activeTabId,
    pdfData,
    commandPaletteOpen,
    viewingLibrary,
    standaloneNotebookOpen,
    activeNotebook,
    notebookDirtyVersion,
    docHash,
    filePath,
    fileName,
    currentPage,
    libraryNav,
    dirtyVersion,
    marginEnabled,
    globalNoteOpen,
    globalDoc,
    showLinkHighlights,
    studyMode,
    storageMode,
    theme,
    accentTheme,
    arcFrameTint,
    openPdf,
    restoreLazyTabs,
    switchTab,
    showLibrary,
    setLibraryNav,
    renamePdfTab,
    syncNotebookTitle,
    setSaveStatus,
    setStorageModeState,
    setNotebooksList,
    setActiveNotebook,
    setStandaloneNotebookOpen,
    setGlobalNoteOpen,
    setCurrentPdfBacklinks,
    setPendingCrossJump,
    setCurrentPage,
    setScale,
    pulseSlideRegion,
    resetWorkspaceForVaultSwitch,
    toggleArcRail,
    setCommandPaletteOpen,
    toAnnotationDoc
  } = useNoteStore(
    useShallow((s) => ({
      isLoaded: s.isLoaded,
      activeTabId: s.activeTabId,
      pdfData: s.pdfData,
      commandPaletteOpen: s.commandPaletteOpen,
      viewingLibrary: s.viewingLibrary,
      standaloneNotebookOpen: s.standaloneNotebookOpen,
      activeNotebook: s.activeNotebook,
      notebookDirtyVersion: s.notebookDirtyVersion,
      docHash: s.docHash,
      filePath: s.filePath,
      fileName: s.fileName,
      currentPage: s.currentPage,
      libraryNav: s.libraryNav,
      dirtyVersion: s.dirtyVersion,
      marginEnabled: s.marginEnabled,
      globalNoteOpen: s.globalNoteOpen,
      globalDoc: s.globalDoc,
      showLinkHighlights: s.showLinkHighlights,
      studyMode: s.studyMode,
      storageMode: s.storageMode,
      theme: s.theme,
      accentTheme: s.accentTheme,
      arcFrameTint: s.arcFrameTint,
      openPdf: s.openPdf,
      restoreLazyTabs: s.restoreLazyTabs,
      switchTab: s.switchTab,
      showLibrary: s.showLibrary,
      setLibraryNav: s.setLibraryNav,
      renamePdfTab: s.renamePdfTab,
      syncNotebookTitle: s.syncNotebookTitle,
      setSaveStatus: s.setSaveStatus,
      setStorageModeState: s.setStorageModeState,
      setNotebooksList: s.setNotebooksList,
      setActiveNotebook: s.setActiveNotebook,
      setStandaloneNotebookOpen: s.setStandaloneNotebookOpen,
      setGlobalNoteOpen: s.setGlobalNoteOpen,
      setCurrentPdfBacklinks: s.setCurrentPdfBacklinks,
      setPendingCrossJump: s.setPendingCrossJump,
      setCurrentPage: s.setCurrentPage,
      setScale: s.setScale,
      pulseSlideRegion: s.pulseSlideRegion,
      resetWorkspaceForVaultSwitch: s.resetWorkspaceForVaultSwitch,
      toggleArcRail: s.toggleArcRail,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
      toAnnotationDoc: s.toAnnotationDoc
    }))
  )

  const [recentFiles, setRecentFiles] = useState<RecentFileEntry[]>([])
  const [folders, setFolders] = useState<CourseFolder[]>([])
  const [notebooks, setNotebooks] = useState<NotebookSummary[]>([])
  const [vaultInfo, setVaultInfo] = useState<VaultInfo | null>(null)
  const [exporting, setExporting] = useState(false)
  const [batchExporting, setBatchExporting] = useState(false)
  const [toast, setToast] = useState<{
    message: string
    actionLabel?: string
    onAction?: () => void
  } | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general')
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string
    message: string
    confirmLabel: string
    onConfirm: () => void
  } | null>(null)
  const [appVersion, setAppVersion] = useState('2.4.0')
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({
    state: 'idle',
    currentVersion: '2.4.0'
  })
  const [createIntent, setCreateIntent] = useState<{
    kind: 'folder' | 'notebook'
    parentId?: string | null
    nonce: number
  } | null>(null)
  const [onboardingStep, setOnboardingStep] = useState(0)
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => {
    try {
      return !window.localStorage.getItem('lecturenote_onboarded_v1')
    } catch {
      return false
    }
  })

  const toastTimerRef = useRef<number | null>(null)
  const pendingPdfRef = useRef<PdfAnnotationDoc | null>(null)
  const pendingNbRef = useRef<NotebookDoc | null>(null)
  const sessionRestoredRef = useRef(false)
  const creatingFirstNbRef = useRef(false)

  const openSettingsExclusive = useCallback(
    (tab: SettingsTab = 'general') => {
      setCommandPaletteOpen(false)
      setSettingsTab(tab)
      setSettingsOpen(true)
    },
    [setCommandPaletteOpen]
  )

  const openOnboardingExclusive = useCallback(
    (step = 0) => {
      setCommandPaletteOpen(false)
      setSettingsOpen(false)
      setOnboardingStep(typeof step === 'number' ? step : 0)
      setShowOnboarding(true)
    },
    [setCommandPaletteOpen]
  )

  const dismissOnboarding = () => {
    setShowOnboarding(false)
    try {
      window.localStorage.setItem('lecturenote_onboarded_v1', '1')
    } catch {
      // ignore
    }
  }

  const showToast = useCallback(
    (msg: string, action?: { label: string; onClick: () => void }) => {
      setToast({ message: msg, actionLabel: action?.label, onAction: action?.onClick })
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
      toastTimerRef.current = window.setTimeout(() => setToast(null), action ? 6500 : 3400)
    },
    []
  )

  useEffect(() => {
    const onNotify = (ev: Event) => {
      const msg = (ev as CustomEvent<string>).detail
      if (typeof msg === 'string' && msg) showToast(msg)
    }
    const onOpenOnboarding = (ev: Event) => {
      const step = (ev as CustomEvent<{ step?: number }>).detail?.step ?? 0
      openOnboardingExclusive(step)
    }
    window.addEventListener('knote:notify', onNotify)
    window.addEventListener('knote:open-onboarding', onOpenOnboarding)
    return () => {
      window.removeEventListener('knote:notify', onNotify)
      window.removeEventListener('knote:open-onboarding', onOpenOnboarding)
    }
  }, [showToast, openOnboardingExclusive])

  // Subscribe to updater status & perform silent startup update check
  useEffect(() => {
    let cancelled = false
    window.api
      .getAppVersion()
      .then((ver) => {
        if (!cancelled && ver) {
          setAppVersion(ver)
          setUpdateStatus((prev) => ({ ...prev, currentVersion: ver }))
          window.api
            .consumeJustUpdated()
            .then((updated) => {
              if (!cancelled && updated) {
                showToast(`已自動靜默更新至 Knote v${ver}！`)
              }
            })
            .catch(() => undefined)
        }
      })
      .catch(() => undefined)

    const unsub = window.api.onUpdateStatus((next) => {
      if (!cancelled) setUpdateStatus(next)
    })

    const timer = window.setTimeout(async () => {
      if (cancelled) return
      try {
        const cfg = await window.api.getUpdateConfig()
        if (!cfg.autoCheckOnStart) return
        const res = await window.api.checkForUpdates()
        if (!cancelled && (res.state === 'available' || res.state === 'ready') && res.latestVersion) {
          showToast(`發現 Knote 新版本 v${res.latestVersion}，點擊左下角「偏好設定」即可靜默升級`)
        }
      } catch {
        // Silent background check never blocks or interrupts user
      }
    }, 3500)

    return () => {
      cancelled = true
      unsub()
      window.clearTimeout(timer)
    }
  }, [showToast])

  // Auto-collapse left Arc sidebar when user snaps the window into narrow OS split-screen (< 820px)
  useEffect(() => {
    let wasWide = window.innerWidth >= 820
    const onResize = () => {
      const isNarrow = window.innerWidth < 820
      if (wasWide && isNarrow && !useNoteStore.getState().arcRailCollapsed) {
        toggleArcRail()
      }
      wasWide = !isNarrow
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [toggleArcRail])

  const refreshLibrary = useCallback(async () => {
    try {
      const data = await window.api.getLibraryData()
      setRecentFiles(data.recentFiles)
      setFolders(data.folders)
      setNotebooks(data.notebooks ?? [])
      setNotebooksList(data.notebooks ?? [])
      setStorageModeState(data.settings.storageMode)
      if (data.vault) setVaultInfo(data.vault)
    } catch {
      // ignore
    }
  }, [setStorageModeState, setNotebooksList])

  const applyImportResult = useCallback(
    async (res: BatchImportPdfsResult | null | undefined) => {
      if (!res || res.canceled) return
      if (res.importedCount === 1 && res.firstPayload) {
        const wasStandaloneNb = useNoteStore.getState().standaloneNotebookOpen
        openPdf(res.firstPayload)
        if (wasStandaloneNb) setGlobalNoteOpen(true)
        await refreshLibrary()
        return
      }
      if (res.importedCount === 1 && res.firstNotebook) {
        await refreshLibrary()
        setActiveNotebook(res.firstNotebook, true)
        showToast(`已匯入文件「${res.firstNotebook.title}」為可編輯筆記`)
        return
      }
      if (res.importedCount > 0) {
        await refreshLibrary()
        const pdfCnt = res.importedPdfCount ?? res.importedPaths.length
        const nbCnt = res.importedNoteCount ?? (res.importedNotebookIds?.length ?? 0)
        const detail =
          pdfCnt > 0 && nbCnt > 0 ? `（${pdfCnt} PDF · ${nbCnt} 筆記）` : ''
        showToast(
          res.failed.length > 0
            ? `已批量匯入 ${res.importedCount} 份文件${detail}（${res.failed.length} 份失敗）`
            : `已批量匯入 ${res.importedCount} 份文件${detail}`
        )
        return
      }
      if (res.failed.length > 0) {
        showToast(`匯入失敗：${res.failed[0].error}`)
      }
    },
    [openPdf, setGlobalNoteOpen, setActiveNotebook, refreshLibrary, showToast]
  )

  // Global customizable shortcuts (Command Palette, Sidebar, Import Docs, New Notebook, Settings)
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (document.querySelector('.knote-settings-backdrop')) return
      const sc = useNoteStore.getState().shortcuts

      if (matchesShortcut(e, sc.commandPalette)) {
        e.preventDefault()
        setCommandPaletteOpen(!useNoteStore.getState().commandPaletteOpen)
      } else if (matchesShortcut(e, sc.toggleSidebar)) {
        e.preventDefault()
        toggleArcRail()
      } else if (matchesShortcut(e, sc.openSettings)) {
        e.preventDefault()
        openSettingsExclusive('general')
      } else if (matchesShortcut(e, sc.importDocs)) {
        e.preventDefault()
        const nav = useNoteStore.getState().libraryNav
        const targetFolder = nav !== 'all' && nav !== 'starred' ? nav : null
        window.api
          .importPdfsDialog(targetFolder)
          .then(applyImportResult)
          .catch(() => undefined)
      } else if (matchesShortcut(e, sc.newNotebook)) {
        e.preventDefault()
        const nav = useNoteStore.getState().libraryNav
        const targetFolder = nav !== 'all' && nav !== 'starred' ? nav : null
        showLibrary()
        setCreateIntent({ kind: 'notebook', parentId: targetFolder, nonce: Date.now() })
      }
    }
    window.addEventListener('keydown', onGlobalKey)
    return () => window.removeEventListener('keydown', onGlobalKey)
  }, [
    setCommandPaletteOpen,
    toggleArcRail,
    openSettingsExclusive,
    applyImportResult,
    showLibrary
  ])

  useEffect(() => {
    refreshLibrary()
    const onRefresh = () => {
      refreshLibrary().catch(() => undefined)
    }
    window.addEventListener('knote:refresh-library', onRefresh)
    return () => window.removeEventListener('knote:refresh-library', onRefresh)
  }, [refreshLibrary, isLoaded, viewingLibrary, standaloneNotebookOpen])

  const refreshBacklinks = useCallback(async () => {
    if (!docHash || !filePath) {
      setCurrentPdfBacklinks([])
      return
    }
    try {
      const list = await window.api.findNotebookBacklinks(docHash, filePath)
      setCurrentPdfBacklinks(list)
    } catch {
      // ignore
    }
  }, [docHash, filePath, setCurrentPdfBacklinks])

  useEffect(() => {
    refreshBacklinks()
  }, [refreshBacklinks])

  useEffect(() => {
    if (!globalNoteOpen) return
    let cancelled = false

    async function syncList() {
      const list = await window.api.listNotebooks()
      if (cancelled) return
      setNotebooks(list)
      setNotebooksList(list)

      const hasLegacyGlobal =
        typeof globalDoc === 'string' &&
        globalDoc.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim().length > 0

      if (
        !activeNotebook &&
        useNoteStore.getState().openNotebooks.length === 0 &&
        list.length === 0 &&
        !creatingFirstNbRef.current
      ) {
        creatingFirstNbRef.current = true
        try {
          const curRecent = recentFiles.find(
            (r) => filePath && r.filePath.toLowerCase() === filePath.toLowerCase()
          )
          const curFolder = curRecent?.folderId
            ? folders.find((f) => f.id === curRecent.folderId)
            : undefined
          const cleanPdfName = fileName ? fileName.replace(/\.pdf$/i, '') : ''
          const fallbackTitle = curFolder?.name
            ? `${curFolder.name} 筆記`
            : cleanPdfName
              ? `${cleanPdfName} 筆記`
              : '我的第一份筆記'
          const created = await window.api.createNotebook(
            fallbackTitle,
            curRecent?.folderId ?? null,
            hasLegacyGlobal ? globalDoc : ''
          )
          if (!cancelled) {
            setActiveNotebook(created, false)
            const updatedList = await window.api.listNotebooks()
            if (!cancelled) {
              setNotebooks(updatedList)
              setNotebooksList(updatedList)
            }
            if (!hasLegacyGlobal) {
              showToast('已自動建立並排筆記，可直接打字或選字連結左側投影片')
            }
          }
        } finally {
          creatingFirstNbRef.current = false
        }
      }
    }

    syncList().catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [
    globalNoteOpen,
    activeNotebook,
    fileName,
    filePath,
    globalDoc,
    recentFiles,
    folders,
    setActiveNotebook,
    setNotebooksList,
    showToast
  ])

  const persistSessionSnapshot = useCallback(() => {
    try {
      const st = useNoteStore.getState()
      const viewKind: SavedSession['viewKind'] =
        st.standaloneNotebookOpen && st.activeNotebook
          ? 'notebook'
          : !st.viewingLibrary && st.isLoaded && st.filePath
            ? 'pdf'
            : 'library'
      const snap: SavedSession = {
        openPdfPaths: st.tabs.map((t) => t.filePath).slice(0, 10),
        activePdfPath: st.filePath,
        activePage: st.currentPage || 1,
        scale: st.scale || 1.15,
        openNotebookIds: st.openNotebooks.map((n) => n.id).slice(0, 10),
        activeNotebookId: st.activeNotebook?.id ?? null,
        viewKind,
        libraryNav: st.libraryNav || 'all',
        globalNoteOpen: st.globalNoteOpen
      }
      window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(snap))
    } catch {
      // ignore storage errors
    }
  }, [])

  const flushAllPendingSaves = useCallback(async () => {
    window.dispatchEvent(new CustomEvent('knote:flush-editors'))
    await new Promise((r) => window.setTimeout(r, 15))
    const latestPdf = pendingPdfRef.current
    if (latestPdf) {
      pendingPdfRef.current = null
      try {
        await window.api.saveAnnotations(latestPdf)
      } catch (err) {
        console.error('Flush PDF annotations failed:', err)
      }
    }
    const latestNb = pendingNbRef.current ?? (useNoteStore.getState().notebookDirtyVersion > 0 ? useNoteStore.getState().activeNotebook : null)
    if (latestNb) {
      pendingNbRef.current = null
      try {
        await window.api.saveNotebook(latestNb)
      } catch (err) {
        console.error('Flush notebook failed:', err)
      }
    }
    persistSessionSnapshot()
  }, [persistSessionSnapshot])

  useEffect(() => {
    const unsubBeforeClose = window.api.onBeforeClose(() => {
      flushAllPendingSaves()
        .catch(() => undefined)
        .finally(() => {
          window.api.notifyFlushDone()
        })
    })
    return unsubBeforeClose
  }, [flushAllPendingSaves])

  // Debounced session persistence so workspace restores cleanly on next launch
  useEffect(() => {
    if (!sessionRestoredRef.current) return
    const timer = window.setTimeout(persistSessionSnapshot, 500)
    return () => window.clearTimeout(timer)
  }, [
    isLoaded,
    viewingLibrary,
    standaloneNotebookOpen,
    filePath,
    currentPage,
    libraryNav,
    globalNoteOpen,
    activeNotebook?.id,
    persistSessionSnapshot
  ])

  useEffect(() => {
    if (!activeNotebook || notebookDirtyVersion === 0) return
    pendingNbRef.current = activeNotebook
    setSaveStatus('saving')
    const timer = window.setTimeout(async () => {
      const latest = useNoteStore.getState().activeNotebook
      if (!latest || latest.id !== activeNotebook.id) return
      pendingNbRef.current = null
      try {
        await window.api.saveNotebook(latest)
        setSaveStatus('saved')
        refreshBacklinks()
      } catch (err) {
        console.error('Notebook auto-save failed:', err)
        setSaveStatus('error')
      }
    }, 350)
    return () => {
      window.clearTimeout(timer)
      const pending = pendingNbRef.current
      if (pending && pending.id === activeNotebook.id && useNoteStore.getState().activeNotebook?.id !== activeNotebook.id) {
        pendingNbRef.current = null
        window.api.saveNotebook(pending).catch(() => undefined)
      }
    }
  }, [activeNotebook?.id, notebookDirtyVersion, setSaveStatus, refreshBacklinks])

  const handleOpenPath = useCallback(
    async (targetPath: string) => {
      const payload = await window.api.openPdfPath(targetPath)
      if (payload) {
        openPdf(payload)
      } else {
        showToast('找不到該 PDF 檔案，可能已被移動或刪除。')
        refreshLibrary()
      }
    },
    [openPdf, showToast, refreshLibrary]
  )

  // On-demand lazy tab hydration: when switching to a restored stub tab (pdfData === null), load its bytes & annotations once
  const hydratingTabRef = useRef<string | null>(null)
  useEffect(() => {
    if (viewingLibrary || standaloneNotebookOpen) return
    if (!activeTabId || pdfData || !filePath) return
    if (hydratingTabRef.current === activeTabId) return
    hydratingTabRef.current = activeTabId
    let cancelled = false
    const targetPath = filePath
    const targetHash = docHash
    const loader = targetHash
      ? window.api.openPdfByHash(targetHash, targetPath)
      : window.api.openPdfPath(targetPath)
    loader
      .then((payload) => {
        if (cancelled) return
        if (payload) {
          openPdf(payload)
        } else {
          showToast('找不到該 PDF 檔案，可能已被移動或刪除。')
        }
      })
      .finally(() => {
        if (hydratingTabRef.current === activeTabId) {
          hydratingTabRef.current = null
        }
      })
    return () => {
      cancelled = true
    }
  }, [viewingLibrary, standaloneNotebookOpen, activeTabId, pdfData, filePath, docHash, openPdf, showToast])

  useEffect(() => {
    let cancelled = false
    window.api
      .getPendingLaunchFile()
      .then(async (launchPath) => {
        if (cancelled) return
        if (launchPath) {
          sessionRestoredRef.current = true
          await handleOpenPath(launchPath)
          return
        }
        // Restore previous workspace session lazily (only load active PDF bytes on boot; background tabs hydrate on click)
        try {
          const raw = window.localStorage.getItem(SESSION_STORAGE_KEY)
          if (!raw) {
            sessionRestoredRef.current = true
            return
          }
          const saved = JSON.parse(raw) as Partial<SavedSession>
          const lib = await window.api.getLibraryData()
          if (cancelled) return
          // Populate library state immediately from this single IPC call
          setRecentFiles(lib.recentFiles)
          setFolders(lib.folders)
          setNotebooks(lib.notebooks ?? [])
          setNotebooksList(lib.notebooks ?? [])
          setStorageModeState(lib.settings.storageMode)
          if (lib.vault) setVaultInfo(lib.vault)

          const hasVaultContent = lib.recentFiles.length > 0 || (lib.notebooks?.length ?? 0) > 0
          if (!hasVaultContent) {
            sessionRestoredRef.current = true
            return
          }
          if (saved.libraryNav && (saved.libraryNav === 'all' || saved.libraryNav === 'starred' || lib.folders.some((f) => f.id === saved.libraryNav))) {
            setLibraryNav(saved.libraryNav)
          }

          const recentByPath = new Map(lib.recentFiles.map((r) => [r.filePath.toLowerCase(), r]))
          const toOpenEntries = (saved.openPdfPaths ?? [])
            .map((p) => recentByPath.get(p.toLowerCase()))
            .filter((r): r is RecentFileEntry => Boolean(r))

          // Register all previously open PDF tabs instantly as lightweight lazy stubs (0 disk reads)
          if (toOpenEntries.length > 0) {
            restoreLazyTabs(
              toOpenEntries.map((r) => ({
                filePath: r.filePath,
                fileName: r.fileName,
                docHash: r.docHash
              }))
            )
          }

          // Only read full PDF bytes on startup if the user was actively viewing a PDF
          if (saved.viewKind === 'pdf' && saved.activePdfPath) {
            const activeRec = recentByPath.get(saved.activePdfPath.toLowerCase())
            if (activeRec) {
              const payload = activeRec.docHash
                ? await window.api.openPdfByHash(activeRec.docHash, activeRec.filePath)
                : await window.api.openPdfPath(activeRec.filePath)
              if (cancelled) return
              if (payload) {
                openPdf(payload)
                if (typeof saved.scale === 'number' && saved.scale >= 0.15 && saved.scale <= 3.0) {
                  setScale(saved.scale)
                }
                if (typeof saved.activePage === 'number' && saved.activePage > 1) {
                  setPendingCrossJump({
                    pdfPath: payload.filePath,
                    docHash: payload.docHash,
                    page: saved.activePage
                  })
                }
                if (saved.globalNoteOpen) setGlobalNoteOpen(true)
              }
            }
          }

          const validNbIds = new Set((lib.notebooks ?? []).map((n) => n.id))
          const nbIdsToLoad = (saved.openNotebookIds ?? []).filter((id) => validNbIds.has(id))
          if (nbIdsToLoad.length > 0) {
            const loadedNbs = await Promise.all(
              nbIdsToLoad.map((nbId) => window.api.loadNotebook(nbId).catch(() => null))
            )
            if (cancelled) return
            for (const loaded of loadedNbs) {
              if (loaded) setActiveNotebook(loaded, false)
            }
          }
          if (saved.activeNotebookId && validNbIds.has(saved.activeNotebookId)) {
            const loaded = await window.api.loadNotebook(saved.activeNotebookId)
            if (cancelled) return
            if (loaded) setActiveNotebook(loaded, saved.viewKind === 'notebook')
          }
          if (saved.viewKind === 'library') {
            showLibrary()
          }
        } catch {
          // ignore corrupted session snapshot
        } finally {
          sessionRestoredRef.current = true
        }
      })
      .catch(() => {
        sessionRestoredRef.current = true
      })

    const unsub = window.api.onOpenFileFromOS((osPath) => {
      if (osPath) handleOpenPath(osPath)
    })
    return () => {
      cancelled = true
      unsub()
    }
  }, [
    handleOpenPath,
    openPdf,
    switchTab,
    setScale,
    setPendingCrossJump,
    setActiveNotebook,
    showLibrary,
    setLibraryNav,
    setGlobalNoteOpen
  ])

  useEffect(() => {
    const inWorkspaceChrome =
      (isLoaded && !viewingLibrary) || (standaloneNotebookOpen && Boolean(activeNotebook))
    const variant = inWorkspaceChrome
      ? theme === 'dark'
        ? 'doc-dark'
        : 'doc-light'
      : theme === 'dark'
        ? 'library-dark'
        : 'library-light'
    window.api.setTitleBarTheme(variant).catch(() => undefined)
  }, [theme, isLoaded, viewingLibrary, standaloneNotebookOpen, activeNotebook])

  useEffect(() => {
    if (!isLoaded || !docHash || dirtyVersion === 0) return
    const snapshot = toAnnotationDoc()
    if (snapshot) pendingPdfRef.current = snapshot
    setSaveStatus('saving')
    const timer = window.setTimeout(async () => {
      const doc = toAnnotationDoc()
      if (!doc || doc.docHash !== docHash) return
      pendingPdfRef.current = null
      try {
        await window.api.saveAnnotations(doc)
        setSaveStatus('saved')
      } catch (err) {
        console.error('Auto-save failed:', err)
        setSaveStatus('error')
      }
    }, 350)
    return () => {
      window.clearTimeout(timer)
      const pending = pendingPdfRef.current
      if (pending && pending.docHash === docHash && useNoteStore.getState().docHash !== docHash) {
        pendingPdfRef.current = null
        window.api.saveAnnotations(pending).catch(() => undefined)
      }
    }
  }, [isLoaded, docHash, dirtyVersion, toAnnotationDoc, setSaveStatus])

  const handleOpenDialog = useCallback(
    async (targetFolderId?: string | null) => {
      const res = await window.api.importPdfsDialog(targetFolderId ?? null)
      await applyImportResult(res)
    },
    [applyImportResult]
  )

  const handleDropPdfFiles = useCallback(
    async (files: File[], targetFolderId?: string | null) => {
      const paths = files
        .map((f) => window.api.getPathForFile(f))
        .filter((p): p is string => Boolean(p && /\.(pdf|docx|md|markdown|txt)$/i.test(p)))
      if (paths.length === 0) {
        showToast('不支援此檔案格式（支援 PDF、Word .docx、Markdown、TXT）')
        return
      }
      const res = await window.api.importPdfPaths(paths, targetFolderId ?? null)
      await applyImportResult(res)
    },
    [applyImportResult, showToast]
  )

  const handleBatchExport = useCallback(
    async (pdfPaths: string[], notebookIds: string[]) => {
      if (pdfPaths.length === 0 && notebookIds.length === 0) return
      setBatchExporting(true)
      try {
        await flushAllPendingSaves()
        const formulaSources: string[] = []
        for (const nbId of notebookIds) {
          try {
            const nb = await window.api.loadNotebook(nbId)
            if (nb?.content && nb.content.includes('data-latex')) {
              formulaSources.push(nb.content)
            }
          } catch {
            // ignore individual formula pre-scan failure
          }
        }
        const curDoc = toAnnotationDoc()
        if (
          curDoc &&
          filePath &&
          pdfPaths.some((p) => p.toLowerCase() === filePath.toLowerCase())
        ) {
          formulaSources.push(
            curDoc.globalDoc || '',
            ...Object.values(curDoc.pageDocs || {}),
            ...curDoc.notes.map((n) => n.content)
          )
        }
        const formulaImages =
          formulaSources.length > 0
            ? await (await import('./utils/formulaRasterizer')).renderFormulasToPngMap(formulaSources)
            : undefined

        const res = await window.api.batchExport({
          pdfPaths,
          notebookIds,
          formulaImages
        })
        if (res.canceled) return
        if (res.exportedCount > 0) {
          const msg =
            res.failed.length > 0
              ? `已匯出 ${res.exportedCount} 份檔案（${res.failed.length} 份失敗）`
              : `已成功批量匯出 ${res.exportedCount} 份檔案`
          showToast(
            msg,
            res.outputDir
              ? {
                  label: '開啟資料夾',
                  onClick: () => {
                    window.api.openPathInExplorer(res.outputDir!).catch(() => undefined)
                  }
                }
              : undefined
          )
        } else if (res.failed.length > 0) {
          showToast(`匯出失敗：${res.failed[0].error}`)
        }
      } catch (err) {
        showToast(`批量匯出失敗：${err instanceof Error ? err.message : String(err)}`)
      } finally {
        setBatchExporting(false)
      }
    },
    [flushAllPendingSaves, toAnnotationDoc, filePath, showToast]
  )

  const handleBatchMoveToFolder = useCallback(
    async (pdfPaths: string[], notebookIds: string[], folderId: string | null) => {
      const total = pdfPaths.length + notebookIds.length
      if (total === 0) return
      for (const fp of pdfPaths) {
        await window.api.updateRecentMeta(fp, { folderId })
      }
      for (const nbId of notebookIds) {
        await window.api.updateNotebookMeta(nbId, { folderId })
      }
      await refreshLibrary()
      const folderName = folderId
        ? folders.find((f) => f.id === folderId)?.name ?? '指定資料夾'
        : '未分類'
      showToast(`已將 ${total} 份檔案移至「${folderName}」`)
    },
    [folders, refreshLibrary, showToast]
  )

  const handleBatchDelete = useCallback(
    (pdfPaths: string[], notebookIds: string[], onDone?: () => void) => {
      const total = pdfPaths.length + notebookIds.length
      if (total === 0) return
      const parts: string[] = []
      if (pdfPaths.length > 0) parts.push(`${pdfPaths.length} 份 PDF`)
      if (notebookIds.length > 0) parts.push(`${notebookIds.length} 份筆記`)
      setConfirmDialog({
        title: `批量刪除 ${total} 份檔案`,
        message: `確定要永久刪除已選取的 ${parts.join('與 ')}？刪除後無法復原。`,
        confirmLabel: `確定刪除 (${total})`,
        onConfirm: async () => {
          setConfirmDialog(null)
          for (const fp of pdfPaths) {
            await window.api.removeRecentFile(fp)
          }
          for (const nbId of notebookIds) {
            await window.api.deleteNotebook(nbId)
            useNoteStore.getState().closeNotebookTab(nbId)
          }
          await refreshLibrary()
          onDone?.()
          showToast(`已刪除 ${total} 份檔案`)
        }
      })
    },
    [refreshLibrary, showToast]
  )

  const handleRemoveRecent = useCallback(
    (targetPath: string) => {
      const target = recentFiles.find((r) => r.filePath.toLowerCase() === targetPath.toLowerCase())
      const displayName = (target?.fileName || '此 PDF').replace(/\.pdf$/i, '')
      setConfirmDialog({
        title: '移除 PDF 檔案',
        message: `確定要從檔案庫移除「${displayName}」？資料庫中的備份檔案將一併刪除。`,
        confirmLabel: '確定移除',
        onConfirm: async () => {
          setConfirmDialog(null)
          const next = await window.api.removeRecentFile(targetPath)
          setRecentFiles(next)
          showToast(`已移除「${displayName}」`)
        }
      })
    },
    [recentFiles, showToast]
  )

  const handleUpdateRecentMeta = useCallback(
    async (
      targetPath: string,
      patch: { folderId?: string | null; starred?: boolean; fileName?: string }
    ) => {
      const next = await window.api.updateRecentMeta(targetPath, patch)
      setRecentFiles(next)
      if (patch.fileName) {
        const clean = patch.fileName.trim()
        if (clean) {
          const normalized = /\.pdf$/i.test(clean) ? clean : `${clean}.pdf`
          renamePdfTab(targetPath, normalized)
        }
      }
    },
    [renamePdfTab]
  )

  const handleRenamePdf = useCallback(
    async (targetPath: string, nextName: string) => {
      const clean = nextName.trim().replace(/\.pdf$/i, '').trim()
      if (!clean) return
      const normalized = `${clean}.pdf`
      const next = await window.api.updateRecentMeta(targetPath, { fileName: normalized })
      setRecentFiles(next)
      renamePdfTab(targetPath, normalized)
      showToast(`已重新命名「${clean}」`)
    },
    [renamePdfTab, showToast]
  )

  const handleCreateFolder = useCallback(
    async (name: string, color: string, parentId?: string | null) => {
      const next = await window.api.createFolder(name, color, parentId ?? null)
      setFolders(next)
      showToast(parentId ? `已建立子資料夾「${name}」` : `已建立資料夾「${name}」`)
    },
    [showToast]
  )

  const handleRenameFolder = useCallback(
    async (id: string, nextName: string) => {
      const clean = nextName.trim()
      if (!clean) return
      const next = await window.api.renameFolder(id, clean)
      setFolders(next)
      showToast(`已重新命名資料夾「${clean}」`)
    },
    [showToast]
  )

  const handleDeleteFolder = useCallback(
    (id: string) => {
      const target = folders.find((f) => f.id === id)
      const name = target?.name || '此資料夾'
      setConfirmDialog({
        title: '刪除資料夾',
        message: `確定要刪除資料夾「${name}」？裡面的 PDF 與筆記檔案會完整保留，並自動移回上層。`,
        confirmLabel: '確定刪除',
        onConfirm: async () => {
          setConfirmDialog(null)
          const data = await window.api.deleteFolder(id)
          setFolders(data.folders)
          setRecentFiles(data.recentFiles)
          setNotebooks(data.notebooks ?? [])
          setNotebooksList(data.notebooks ?? [])
          showToast(`已刪除資料夾「${name}」`)
        }
      })
    },
    [folders, setNotebooksList, showToast]
  )

  const handleCreateNotebook = useCallback(
    async (
      title: string,
      folderId?: string | null,
      openStandalone = false,
      template: NoteTemplateKind = 'blank'
    ) => {
      const initialHtml = template === 'cheatsheet' ? buildCheatSheetTemplateHtml(title) : ''
      const created = await window.api.createNotebook(title, folderId ?? null, initialHtml)
      const list = await window.api.listNotebooks()
      setNotebooks(list)
      setNotebooksList(list)
      if (template === 'cheatsheet') {
        useNoteStore.getState().setNotePageSize('cheatsheet')
        useNoteStore.getState().setNoteLayoutMode('paged')
      }
      setActiveNotebook(created, openStandalone)
      showToast(
        template === 'cheatsheet'
          ? `已建立速查表「${created.title}」（窄邊距雙欄 A4 模式）`
          : `已建立筆記「${created.title}」`
      )
    },
    [setActiveNotebook, setNotebooksList, showToast]
  )

  const handleOpenNotebook = useCallback(
    async (id: string, openStandalone = false) => {
      const loaded = await window.api.loadNotebook(id)
      if (!loaded) {
        showToast('找不到該筆記文件')
        return
      }
      const st = useNoteStore.getState()
      if (!openStandalone && st.tabs.length > 0) {
        setActiveNotebook(loaded, false)
        setStandaloneNotebookOpen(false)
        setGlobalNoteOpen(true)
        if (st.viewingLibrary) {
          st.returnToWorkspace()
        }
        return
      }
      setActiveNotebook(loaded, openStandalone)
    },
    [setActiveNotebook, setStandaloneNotebookOpen, setGlobalNoteOpen, showToast]
  )

  const handleUpdateNotebookMeta = useCallback(
    async (
      id: string,
      patch: { title?: string; folderId?: string | null; starred?: boolean }
    ) => {
      const next = await window.api.updateNotebookMeta(id, patch)
      setNotebooks(next)
      setNotebooksList(next)
      if (patch.title !== undefined) {
        syncNotebookTitle(id, patch.title)
      }
    },
    [setNotebooksList, syncNotebookTitle]
  )

  const handleDeleteNotebook = useCallback(
    (id: string) => {
      const target = notebooks.find((n) => n.id === id)
      const title = target?.title || '此筆記'
      setConfirmDialog({
        title: '永久刪除筆記',
        message: `確定要永久刪除筆記「${title}」？刪除後無法復原。`,
        confirmLabel: '永久刪除',
        onConfirm: async () => {
          setConfirmDialog(null)
          const next = await window.api.deleteNotebook(id)
          setNotebooks(next)
          setNotebooksList(next)
          useNoteStore.getState().closeNotebookTab(id)
          showToast(`已刪除筆記「${title}」`)
        }
      })
    },
    [notebooks, setNotebooksList, showToast]
  )

  const handleJumpCrossPdf = useCallback(
    async (
      targetPdfPath: string | undefined,
      page: number,
      rects?: HighlightRect[],
      targetDocHash?: string
    ) => {
      const state = useNoteStore.getState()
      const currentPath = state.filePath
      const currentHash = state.docHash
      const samePdf =
        (targetDocHash && currentHash && targetDocHash === currentHash) ||
        (!targetDocHash && !targetPdfPath) ||
        (targetPdfPath && currentPath && targetPdfPath.toLowerCase() === currentPath.toLowerCase())

      if (samePdf && state.isLoaded && !state.viewingLibrary && !state.standaloneNotebookOpen) {
        window.dispatchEvent(new CustomEvent('lecturenote:jump-page', { detail: { page } }))
        setCurrentPage(page)
        if (rects && rects.length > 0) {
          pulseSlideRegion(page, rects)
        }
        return
      }

      const payload = targetDocHash
        ? await window.api.openPdfByHash(targetDocHash, targetPdfPath)
        : targetPdfPath
          ? await window.api.openPdfPath(targetPdfPath)
          : currentPath
            ? await window.api.openPdfPath(currentPath)
            : null

      if (!payload) {
        showToast(`找不到目標 PDF：${targetPdfPath || targetDocHash || '未知檔案'}`)
        return
      }
      setPendingCrossJump({
        pdfPath: payload.filePath,
        docHash: payload.docHash,
        page,
        rects
      })
      openPdf(payload)
      setGlobalNoteOpen(true)
    },
    [openPdf, setGlobalNoteOpen, setPendingCrossJump, setCurrentPage, pulseSlideRegion, showToast]
  )

  const handleOpenBacklinkNotebook = useCallback(
    async (notebookId: string, linkId: string) => {
      const state = useNoteStore.getState()
      const alreadyLoaded = state.activeNotebook?.id === notebookId && state.globalNoteOpen
      if (!alreadyLoaded) {
        const loaded = await window.api.loadNotebook(notebookId)
        if (!loaded) {
          showToast('找不到對應的筆記文件')
          return
        }
        setActiveNotebook(loaded, false)
        setGlobalNoteOpen(true)
      }
      window.setTimeout(
        () => {
          window.dispatchEvent(
            new CustomEvent('lecturenote:jump-to-note-anchor', {
              detail: { scope: 'global', globalLinkId: linkId }
            })
          )
        },
        alreadyLoaded ? 20 : 120
      )
    },
    [setActiveNotebook, setGlobalNoteOpen, showToast]
  )

  const handleChooseVaultFolder = useCallback(async () => {
    const res = await window.api.chooseVaultFolder()
    if (res.canceled) return
    if (res.error) {
      showToast(`切換資料庫失敗：${res.error}`)
      return
    }
    if (res.vault) {
      resetWorkspaceForVaultSwitch()
      setVaultInfo(res.vault)
      await refreshLibrary()
      showToast(
        (res.migratedCount ?? 0) > 0
          ? `已切換資料庫並同步搬移 ${res.migratedCount} 個檔案至新位置！`
          : `已切換資料庫位置：${res.vault.vaultPath}`
      )
    }
  }, [resetWorkspaceForVaultSwitch, refreshLibrary, showToast])

  const handleOpenVaultInExplorer = useCallback(async () => {
    await window.api.openVaultInExplorer()
  }, [])

  const handleChangeStorageMode = useCallback(
    async (nextMode: StorageMode) => {
      const updated = await window.api.setStorageMode(nextMode)
      setStorageModeState(updated.storageMode)
      showToast(
        updated.storageMode === 'adjacent'
          ? '已切換為「PDF 同目錄 .lecturenote/ 儲存」，放 OneDrive 即可自動同步！'
          : '已切換為本機 AppData 儲存'
      )
    },
    [setStorageModeState, showToast]
  )

  const handleExportPdf = useCallback(async () => {
    const doc = toAnnotationDoc()
    if (!doc || !filePath) return
    setExporting(true)
    try {
      const sources: string[] = [
        doc.globalDoc || '',
        ...Object.values(doc.pageDocs || {}),
        ...doc.notes.map((n) => n.content)
      ]
      const { renderFormulasToPngMap } = await import('./utils/formulaRasterizer')
      const formulaImages = await renderFormulasToPngMap(sources)

      const res = await window.api.exportPdf({
        pdfPath: filePath,
        annotations: doc,
        includeMargin: marginEnabled,
        formulaImages
      })
      if (res.error) {
        showToast(`匯出失敗：${res.error}`)
      } else if (res.outputPath) {
        showToast(`已成功匯出至：${res.outputPath}`)
      }
    } finally {
      setExporting(false)
    }
  }, [toAnnotationDoc, filePath, marginEnabled, showToast])

  const currentPdfRecent = recentFiles.find(
    (r) => filePath && r.filePath.toLowerCase() === filePath.toLowerCase()
  )
  const currentPdfFolderId = currentPdfRecent?.folderId ?? null
  const currentPdfFolderName = currentPdfFolderId
    ? folders.find((f) => f.id === currentPdfFolderId)?.name ?? null
    : null

  const showStandaloneNb = standaloneNotebookOpen && Boolean(activeNotebook)
  const showWorkspace = !showStandaloneNb && isLoaded && !viewingLibrary

  // Auto-collapse left spatial rail once when split workspace is active on narrow windows (< 1150px)
  const prevNarrowRef = useRef<boolean>(typeof window !== 'undefined' ? window.innerWidth < 1150 : false)
  const prevSplitActiveRef = useRef<boolean>(false)
  useEffect(() => {
    const splitActive = showWorkspace && globalNoteOpen
    const check = () => {
      const isNarrow = window.innerWidth < 1150
      const crossedToNarrow = isNarrow && !prevNarrowRef.current
      const openedSplitNarrow = isNarrow && splitActive && !prevSplitActiveRef.current
      if (splitActive && (crossedToNarrow || openedSplitNarrow)) {
        useNoteStore.getState().setArcRailCollapsed(true)
      }
      prevNarrowRef.current = isNarrow
      prevSplitActiveRef.current = splitActive
    }
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [showWorkspace, globalNoteOpen])

  type NavHistoryEntry =
    | { kind: 'library'; nav: string }
    | { kind: 'pdf'; filePath: string; docHash?: string | null; page: number }
    | { kind: 'notebook'; notebookId: string }

  const navHistoryRef = useRef<NavHistoryEntry[]>([])
  const navIndexRef = useRef<number>(-1)
  const restoringNavRef = useRef<boolean>(false)
  const restoringTimerRef = useRef<number | null>(null)
  const lastNavTriggerAtRef = useRef<number>(0)

  // Record in-app navigation history (Library folders/views, PDF tabs & jumps, Standalone notebooks)
  useEffect(() => {
    if (restoringNavRef.current) return
    const nextEntry: NavHistoryEntry = showStandaloneNb && activeNotebook
      ? { kind: 'notebook', notebookId: activeNotebook.id }
      : showWorkspace && filePath
        ? { kind: 'pdf', filePath, docHash, page: currentPage }
        : { kind: 'library', nav: libraryNav }

    const stack = navHistoryRef.current
    const idx = navIndexRef.current
    const cur = idx >= 0 ? stack[idx] : null

    if (!cur) {
      navHistoryRef.current = [nextEntry]
      navIndexRef.current = 0
      return
    }

    if (cur.kind === nextEntry.kind) {
      if (cur.kind === 'library' && nextEntry.kind === 'library' && cur.nav === nextEntry.nav) {
        return
      }
      if (
        cur.kind === 'notebook' &&
        nextEntry.kind === 'notebook' &&
        cur.notebookId === nextEntry.notebookId
      ) {
        return
      }
      if (
        cur.kind === 'pdf' &&
        nextEntry.kind === 'pdf' &&
        cur.filePath.toLowerCase() === nextEntry.filePath.toLowerCase()
      ) {
        // Track continuous 1-page scroll silently on the current entry, push new entry for >=2 page jumps
        if (Math.abs(cur.page - nextEntry.page) < 2) {
          stack[idx] = { ...cur, page: nextEntry.page }
          return
        }
      }
    }

    const trimmed = stack.slice(0, idx + 1)
    trimmed.push(nextEntry)
    if (trimmed.length > 80) {
      trimmed.shift()
    }
    navHistoryRef.current = trimmed
    navIndexRef.current = trimmed.length - 1
  }, [showStandaloneNb, activeNotebook?.id, showWorkspace, filePath, docHash, currentPage, libraryNav])

  const navigateHistory = useCallback(
    async (direction: 'back' | 'forward') => {
      const now = Date.now()
      if (now - lastNavTriggerAtRef.current < 80) return
      lastNavTriggerAtRef.current = now

      const targetIdx = direction === 'back' ? navIndexRef.current - 1 : navIndexRef.current + 1
      const entry = navHistoryRef.current[targetIdx]
      if (!entry) return

      navIndexRef.current = targetIdx
      restoringNavRef.current = true
      if (restoringTimerRef.current) window.clearTimeout(restoringTimerRef.current)

      const finishRestore = () => {
        if (restoringTimerRef.current) window.clearTimeout(restoringTimerRef.current)
        restoringTimerRef.current = window.setTimeout(() => {
          restoringNavRef.current = false
        }, 140)
      }

      try {
        if (entry.kind === 'library') {
          setLibraryNav(entry.nav)
          showLibrary()
          return
        }

        if (entry.kind === 'notebook') {
          const curNb = useNoteStore.getState().activeNotebook
          if (curNb && curNb.id === entry.notebookId) {
            setStandaloneNotebookOpen(true)
          } else {
            const loaded = await window.api.loadNotebook(entry.notebookId)
            if (loaded) {
              setActiveNotebook(loaded, true)
            }
          }
          return
        }

        if (entry.kind === 'pdf') {
          const st = useNoteStore.getState()
          const existingTab = st.tabs.find(
            (t) => t.filePath.toLowerCase() === entry.filePath.toLowerCase()
          )
          if (existingTab) {
            switchTab(existingTab.id)
            window.setTimeout(() => {
              if (entry.page > 0) {
                window.dispatchEvent(
                  new CustomEvent('lecturenote:jump-page', { detail: { page: entry.page } })
                )
                setCurrentPage(entry.page)
              }
            }, 40)
          } else {
            const payload = entry.docHash
              ? await window.api.openPdfByHash(entry.docHash, entry.filePath)
              : await window.api.openPdfPath(entry.filePath)
            if (payload) {
              if (entry.page > 1) {
                setPendingCrossJump({
                  pdfPath: payload.filePath,
                  docHash: payload.docHash,
                  page: entry.page
                })
              }
              openPdf(payload)
            }
          }
        }
      } finally {
        finishRestore()
      }
    },
    [
      setLibraryNav,
      showLibrary,
      setStandaloneNotebookOpen,
      setActiveNotebook,
      switchTab,
      setCurrentPage,
      setPendingCrossJump,
      openPdf
    ]
  )

  // Mouse side buttons (Button 4 Back / Button 5 Forward) + Electron app-command + Alt+ArrowLeft/Right
  useEffect(() => {
    const unsubIpc = window.api.onNavHistory((direction) => {
      navigateHistory(direction)
    })

    const onMouseDownOrAux = (e: MouseEvent) => {
      if (e.button === 3 || e.button === 4) {
        e.preventDefault()
        e.stopPropagation()
      }
    }

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault()
        e.stopPropagation()
        navigateHistory('back')
      } else if (e.button === 4) {
        e.preventDefault()
        e.stopPropagation()
        navigateHistory('forward')
      }
    }

    const onAltArrow = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        navigateHistory('back')
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        navigateHistory('forward')
      }
    }

    window.addEventListener('mousedown', onMouseDownOrAux, true)
    window.addEventListener('auxclick', onMouseDownOrAux, true)
    window.addEventListener('mouseup', onMouseUp, true)
    window.addEventListener('keydown', onAltArrow)

    return () => {
      unsubIpc()
      window.removeEventListener('mousedown', onMouseDownOrAux, true)
      window.removeEventListener('auxclick', onMouseDownOrAux, true)
      window.removeEventListener('mouseup', onMouseUp, true)
      window.removeEventListener('keydown', onAltArrow)
    }
  }, [navigateHistory])

  return (
    <div
      className={`app-shell ${showLinkHighlights ? '' : 'hide-link-highlights'} ${studyMode ? 'study-mode-active' : ''}`}
      data-theme={theme}
      data-accent={accentTheme}
      data-arc-tint={arcFrameTint}
      data-platform={vaultInfo?.platform ?? 'win32'}
    >
      <div className="arc-shell">
        <ArcSidebar
          recentFiles={recentFiles}
          folders={folders}
          notebooks={notebooks}
          vaultInfo={vaultInfo}
          onOpenDialog={handleOpenDialog}
          onOpenRecent={handleOpenPath}
          onOpenNotebook={(id, st) => handleOpenNotebook(id, st)}
          onRequestCreateNotebook={(fid) =>
            setCreateIntent({ kind: 'notebook', parentId: fid ?? null, nonce: Date.now() })
          }
          onRequestCreateFolder={(pid) =>
            setCreateIntent({ kind: 'folder', parentId: pid ?? null, nonce: Date.now() })
          }
          onRenameFolder={handleRenameFolder}
          onRenamePdf={handleRenamePdf}
          onDeleteFolder={handleDeleteFolder}
          onMoveFileToFolder={(fp, fid) => handleUpdateRecentMeta(fp, { folderId: fid })}
          onMoveNotebookToFolder={(nbId, fid) => handleUpdateNotebookMeta(nbId, { folderId: fid })}
          onOpenSettings={openSettingsExclusive}
          onOpenOnboarding={openOnboardingExclusive}
          updateAvailable={updateStatus.state === 'available' || updateStatus.state === 'ready'}
        />

        <div className="arc-window">
          {showStandaloneNb ? (
            <Suspense fallback={<div style={{ flex: 1, background: 'var(--bg-surface)' }} />}>
              <GlobalNotePanel
                standalone
                platform={vaultInfo?.platform}
                folders={folders}
                defaultFolderId={activeNotebook?.folderId ?? currentPdfFolderId}
                onJumpCrossPdf={handleJumpCrossPdf}
                onSwitchNotebook={(id, st) => handleOpenNotebook(id, st)}
                onCreateNotebook={(title, folderId, template) =>
                  handleCreateNotebook(title, folderId ?? null, true, template)
                }
                onOpenPdfDialog={() => handleOpenDialog(null)}
                onNotify={showToast}
              />
            </Suspense>
          ) : showWorkspace ? (
            <>
              <Toolbar
                folderName={currentPdfFolderName}
                platform={vaultInfo?.platform}
                onExportPdf={handleExportPdf}
                onRenamePdf={filePath ? (nextName) => handleRenamePdf(filePath, nextName) : undefined}
                onOpenShortcutSettings={() => openSettingsExclusive('shortcuts')}
                onOpenOnboarding={openOnboardingExclusive}
                exporting={exporting}
              />
              <Suspense fallback={<div style={{ flex: 1, background: 'var(--bg-canvas)' }} />}>
                <PdfWorkspace
                  folders={folders}
                  currentPdfFolderId={currentPdfFolderId}
                  onOpenDialog={() => handleOpenDialog(null)}
                  onExportPdf={handleExportPdf}
                  onDropPdfFiles={(files) => handleDropPdfFiles(files, null)}
                  onJumpCrossPdf={handleJumpCrossPdf}
                  onSwitchNotebook={(id, st) => handleOpenNotebook(id, st)}
                  onCreateNotebook={(title, folderId, template) =>
                    handleCreateNotebook(title, folderId ?? null, false, template)
                  }
                  onOpenBacklinkNotebook={handleOpenBacklinkNotebook}
                  onNotify={showToast}
                />
              </Suspense>
            </>
          ) : (
            <WelcomeView
              recentFiles={recentFiles}
              folders={folders}
              notebooks={notebooks}
              vaultInfo={vaultInfo}
              storageMode={storageMode}
              createIntent={createIntent}
              onClearCreateIntent={() => setCreateIntent(null)}
              onOpenDialog={handleOpenDialog}
              onOpenRecent={handleOpenPath}
              onRemoveRecent={handleRemoveRecent}
              onUpdateRecentMeta={handleUpdateRecentMeta}
              onCreateNotebook={(title, folderId, template) =>
                handleCreateNotebook(title, folderId, true, template)
              }
              onOpenNotebook={(id, st) => handleOpenNotebook(id, st)}
              onUpdateNotebookMeta={handleUpdateNotebookMeta}
              onDeleteNotebook={handleDeleteNotebook}
              onCreateFolder={handleCreateFolder}
              onRenameFolder={handleRenameFolder}
              onRenamePdf={handleRenamePdf}
              onChangeStorageMode={handleChangeStorageMode}
              onDropPdfFiles={handleDropPdfFiles}
              onBatchExport={handleBatchExport}
              onBatchMoveToFolder={handleBatchMoveToFolder}
              onBatchDelete={handleBatchDelete}
              batchExporting={batchExporting}
            />
          )}
        </div>
      </div>

      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            recentFiles={recentFiles}
            folders={folders}
            notebooks={notebooks}
            platform={vaultInfo?.platform}
            onOpenDialog={() => handleOpenDialog(null)}
            onOpenRecent={handleOpenPath}
            onOpenNotebook={(id, st) => handleOpenNotebook(id, st)}
            onRequestCreateNotebook={() =>
              setCreateIntent({ kind: 'notebook', parentId: null, nonce: Date.now() })
            }
            onRequestCreateFolder={() =>
              setCreateIntent({ kind: 'folder', parentId: null, nonce: Date.now() })
            }
            onExportPdf={handleExportPdf}
            onOpenSettings={openSettingsExclusive}
          />
        </Suspense>
      )}

      <ConfirmDialog
        open={Boolean(confirmDialog)}
        title={confirmDialog?.title ?? ''}
        message={confirmDialog?.message ?? ''}
        confirmLabel={confirmDialog?.confirmLabel ?? '確定刪除'}
        onConfirm={() => confirmDialog?.onConfirm()}
        onCancel={() => setConfirmDialog(null)}
      />

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal
            open={settingsOpen}
            initialTab={settingsTab}
            appVersion={appVersion}
            vaultInfo={vaultInfo}
            updateStatus={updateStatus}
            onClose={() => setSettingsOpen(false)}
            onUpdateStatusChange={setUpdateStatus}
            onChooseVaultFolder={handleChooseVaultFolder}
            onOpenVaultInExplorer={handleOpenVaultInExplorer}
            onNotify={showToast}
          />
        </Suspense>
      )}

      {showOnboarding && (
        <Suspense fallback={null}>
          <OnboardingModal
            vaultInfo={vaultInfo}
            initialStep={onboardingStep}
            onChooseVaultFolder={handleChooseVaultFolder}
            onImportDocs={() => {
              dismissOnboarding()
              handleOpenDialog(null)
            }}
            onClose={dismissOnboarding}
          />
        </Suspense>
      )}

      {toast && (
        <div className="toast">
          <span>{toast.message}</span>
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              className="toast-action-btn"
              onClick={() => {
                toast.onAction?.()
                setToast(null)
              }}
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
