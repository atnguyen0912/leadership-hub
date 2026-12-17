import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import { formatCurrency, formatDateTime } from '../utils/formatters';
import { checkReceiptLines, confirmReceiptCosts, indexMenuItems } from '../utils/receiptChecks';
import { emptyPurchaseForm, loadPurchaseDraft, savePurchaseDraft, clearPurchaseDraft, isPurchaseFormEmpty } from '../utils/purchaseDraft';
import { useAuth } from '../contexts';
import {
  DashboardSection,
  ReportsSection,
  ActiveSessionsSection,
  SessionHistorySection,
  CashboxSection,
  ProgramsListSection,
  InventoryStockSection,
  ReimbursementSection,
  BooksCheckSection,
  ReceiptsNeededBanner,
  CashAppSection,
  LossesSection,
  ProgramsEarningsSection,
  InventoryLotsSection,
  InventoryMovementsSection,
  InventoryCountSection,
  InventoryVerificationModal,
  SessionStartInventory,
  ArchiveSection
} from '../components/cashbox';
import { MenuItemCard } from '../components/menu';
import '../styles/MenuOrganization.css';

function CashBoxAdmin() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [cashbox, setCashbox] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [programsWithEarnings, setProgramsWithEarnings] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Sidebar navigation state
  const [activeSection, setActiveSection] = useState('dashboard');
  const [activeSubSection, setActiveSubSection] = useState(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Legacy tab state (for backwards compatibility during transition)
  const [activeTab, setActiveTab] = useState('sessions');

  // Create session form
  const [sessionName, setSessionName] = useState('');
  const [sessionProgramId, setSessionProgramId] = useState('');
  const [creatingSession, setCreatingSession] = useState(false);
  const [isTestSession, setIsTestSession] = useState(false);
  // Session start inventory flow
  const [showSessionStartInventory, setShowSessionStartInventory] = useState(false);
  const [newlyCreatedSessionId, setNewlyCreatedSessionId] = useState(null);

  // Program management
  const [newProgramName, setNewProgramName] = useState('');
  const [addingProgram, setAddingProgram] = useState(false);

  // Menu management
  const [newItemName, setNewItemName] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [newItemParentId, setNewItemParentId] = useState('');
  const [newItemNeedsIngredients, setNewItemNeedsIngredients] = useState(false);
  const [addingMenuItem, setAddingMenuItem] = useState(false);
  const [activeMenuTab, setActiveMenuTab] = useState('all');
  const [menuViewMode, setMenuViewMode] = useState('list'); // 'grid' or 'list'
  const [listEditPrices, setListEditPrices] = useState({}); // { [itemId]: { price, unitCost } }
  const [collapsedMenuCategories, setCollapsedMenuCategories] = useState(new Set());
  // New item type fields (Phase 1)
  const [newItemType, setNewItemType] = useState('sellable');
  const [newItemContainerName, setNewItemContainerName] = useState('');
  const [newItemServingsPerContainer, setNewItemServingsPerContainer] = useState('');
  const [newItemCostPerContainer, setNewItemCostPerContainer] = useState('');
  const [newItemUnitCost, setNewItemUnitCost] = useState('');

  // Edit menu item
  const [editingMenuItemId, setEditingMenuItemId] = useState(null);
  const [editMenuItemName, setEditMenuItemName] = useState('');
  const [editMenuItemPrice, setEditMenuItemPrice] = useState('');
  const [editMenuItemUnitCost, setEditMenuItemUnitCost] = useState('');
  const [editMenuItemTrackInventory, setEditMenuItemTrackInventory] = useState(true);
  const [editMenuItemType, setEditMenuItemType] = useState('sellable');
  const [editMenuItemParentId, setEditMenuItemParentId] = useState('');

  // Edit program
  const [editingProgramId, setEditingProgramId] = useState(null);
  const [editProgramName, setEditProgramName] = useState('');

  // Program transactions
  const [transactionProgramId, setTransactionProgramId] = useState(null);
  const [transactionType, setTransactionType] = useState('deposit');
  const [transactionAmount, setTransactionAmount] = useState('');
  const [transactionDescription, setTransactionDescription] = useState('');

  // Program log view
  const [logProgramId, setLogProgramId] = useState(null);
  const [programLog, setProgramLog] = useState([]);
  const [loadingLog, setLoadingLog] = useState(false);

  // Drag and drop for menu items
  const [draggedItem, setDraggedItem] = useState(null);
  const [dragOverItem, setDragOverItem] = useState(null);
  const [dropIndicator, setDropIndicator] = useState(null); // { itemId, position: 'before'|'after'|'into', parentId }

  // Collapsed categories
  const [collapsedCategories, setCollapsedCategories] = useState(new Set());

  // CSV operations
  const [savingCSV, setSavingCSV] = useState(false);

  // Edit main cashbox
  const [editingCashbox, setEditingCashbox] = useState(false);
  const [editQuarters, setEditQuarters] = useState(0);
  const [editBills1, setEditBills1] = useState(0);
  const [editBills5, setEditBills5] = useState(0);
  const [editBills10, setEditBills10] = useState(0);
  const [editBills20, setEditBills20] = useState(0);
  const [editBills50, setEditBills50] = useState(0);
  const [editBills100, setEditBills100] = useState(0);

  // Purchases state
  const [purchases, setPurchases] = useState([]);
  const [showPurchaseForm, setShowPurchaseForm] = useState(false);
  // An unsaved receipt survives closing the window or the browser (see purchaseDraft.js)
  const [purchaseDraftSavedAt, setPurchaseDraftSavedAt] = useState(() => loadPurchaseDraft()?.savedAt || null);
  const [purchaseFormData, setPurchaseFormData] = useState(() => loadPurchaseDraft()?.form || emptyPurchaseForm());
  const [submittingPurchase, setSubmittingPurchase] = useState(false);
  const [purchaseItemSearchQueries, setPurchaseItemSearchQueries] = useState({});
  const [purchaseItemDropdownOpen, setPurchaseItemDropdownOpen] = useState(null);
  const [dropdownHighlightIndex, setDropdownHighlightIndex] = useState(0);

  // Keyboard navigation state
  const [focusedRowIndex, setFocusedRowIndex] = useState(null);
  const [confirmedRows, setConfirmedRows] = useState(new Set());
  const purchaseRowRefs = useRef([]);

  // Pending COGS sessions
  const [pendingCogsSessions, setPendingCogsSessions] = useState([]);
  const [recalculatingCogs, setRecalculatingCogs] = useState(null);

  // Auto-populate quantity hints
  const [purchaseItemHints, setPurchaseItemHints] = useState({});

  // Edit existing purchase
  const [editingPurchaseId, setEditingPurchaseId] = useState(null);
  const [editingPurchaseData, setEditingPurchaseData] = useState(null);
  const [loadingPurchaseDetails, setLoadingPurchaseDetails] = useState(false);

  // Inventory refresh state
  const [refreshingInventory, setRefreshingInventory] = useState(false);

  // Quick create item modal
  const [showQuickCreateModal, setShowQuickCreateModal] = useState(false);
  const [quickCreateLoading, setQuickCreateLoading] = useState(false);
  const [quickCreateData, setQuickCreateData] = useState({
    name: '',
    itemType: 'menu', // 'menu' | 'supply' | 'component' | 'producer'
    unitCost: '',
    quantity: '',
    price: '',
    componentOf: '' // Parent menu item ID if making this a component
  });
  const [quickCreateForIndex, setQuickCreateForIndex] = useState(null);

  // Purchase templates (quick-add bundles)
  const [purchaseTemplates, setPurchaseTemplates] = useState([]);
  const [showCreateTemplateModal, setShowCreateTemplateModal] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');

  // Stock update state
  const [showStockUpdateForm, setShowStockUpdateForm] = useState(false);
  const [stockUpdateData, setStockUpdateData] = useState({
    menuItemId: '',
    quantity: '',
    unitCost: '',
    notes: ''
  });

  // Inventory state
  const [inventoryItems, setInventoryItems] = useState([]);
  const [selectedInventoryItem, setSelectedInventoryItem] = useState(null);
  const [inventoryLots, setInventoryLots] = useState([]);
  const [showAdjustmentForm, setShowAdjustmentForm] = useState(false);
  const [adjustmentData, setAdjustmentData] = useState({
    adjustmentType: 'lost',
    quantity: '',
    notes: ''
  });
  // Inventory verification modal state
  const [showVerificationModal, setShowVerificationModal] = useState(false);
  const [savingVerification, setSavingVerification] = useState(false);

  // CashApp and reimbursement state
  const [cashAppBalance, setCashAppBalance] = useState(0);
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');

  // Profit distribution state
  const [showDistributeModal, setShowDistributeModal] = useState(false);
  const [selectedSession, setSelectedSession] = useState(null);
  const [distributionAmounts, setDistributionAmounts] = useState({});
  const [sessionDistributions, setSessionDistributions] = useState({});

  // Losses state
  const [losses, setLosses] = useState([]);
  const [lossesSummary, setLossesSummary] = useState({ byType: [], totals: { total_count: 0, total_amount: 0 } });
  const [showAddLossForm, setShowAddLossForm] = useState(false);
  const [lossFormData, setLossFormData] = useState({
    sessionId: '',
    programId: '',
    lossType: 'spoilage',
    amount: '',
    description: ''
  });

  // Reports state
  const [reportStartDate, setReportStartDate] = useState('');
  const [reportSortBy, setReportSortBy] = useState('units');
  const [reportEndDate, setReportEndDate] = useState('');
  const [reportSummary, setReportSummary] = useState(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [selectedReport, setSelectedReport] = useState('');
  const [reportData, setReportData] = useState([]);
  const [loadingReportData, setLoadingReportData] = useState(false);
  const [reportSessionFilter, setReportSessionFilter] = useState('');
  const [reportProgramFilter, setReportProgramFilter] = useState('');

  // Session details view state
  const [showSessionDetails, setShowSessionDetails] = useState(false);
  const [sessionDetailsData, setSessionDetailsData] = useState(null);
  const [sessionOrders, setSessionOrders] = useState([]);
  const [loadingSessionDetails, setLoadingSessionDetails] = useState(false);

  // Inventory movements state
  const [inventoryTransactions, setInventoryTransactions] = useState([]);
  const [inventorySessionSales, setInventorySessionSales] = useState([]);
  const [inventoryComponentUsage, setInventoryComponentUsage] = useState([]);
  const [loadingTransactions, setLoadingTransactions] = useState(false);

  // Program charges state
  const [programCharges, setProgramCharges] = useState([]);
  const [programChargesSummary, setProgramChargesSummary] = useState([]);
  const [loadingCharges, setLoadingCharges] = useState(false);

  // Reimbursement state
  const [reimbursementData, setReimbursementData] = useState(null);
  const [reimbursementLedger, setReimbursementLedger] = useState([]);
  const [loadingReimbursement, setLoadingReimbursement] = useState(false);

  // Ingredient assignment state
  const [pendingIngredient, setPendingIngredient] = useState(null); // { id, name } of item just set to ingredient
  const [ingredientParentItems, setIngredientParentItems] = useState([]); // sellable/composite items to pick from

  // Composite item editing state
  const [editingCompositeItem, setEditingCompositeItem] = useState(null);
  const [compositeComponents, setCompositeComponents] = useState([]);
  const [availableComponents, setAvailableComponents] = useState([]);
  const [loadingComponents, setLoadingComponents] = useState(false);

  useEffect(() => {
    fetchData();
    fetchPurchases();
    fetchPendingCogsSessions();
    fetchPurchaseTemplates();
    fetchInventory();
    fetchCashAppBalance();
    fetchLosses();
  }, []);

  // Refresh inventory when accessing the inventory stock section
  useEffect(() => {
    if (activeSection === 'inventory' && activeSubSection === 'stock') {
      refreshInventoryData();
    }
  }, [activeSection, activeSubSection]);

  const fetchPurchases = async () => {
    try {
      const response = await fetch('/api/purchases');
      const data = await response.json();
      if (response.ok) {
        setPurchases(data);
      }
    } catch (err) {
      console.error('Failed to fetch purchases:', err);
    }
  };

  const fetchPurchaseTemplates = async () => {
    try {
      const response = await fetch('/api/purchase-templates');
      const data = await response.json();
      if (response.ok) {
        setPurchaseTemplates(data);
      }
    } catch (err) {
      console.error('Failed to fetch purchase templates:', err);
    }
  };

  const fetchInventory = async () => {
    try {
      const response = await fetch('/api/inventory');
      const data = await response.json();
      if (response.ok) {
        setInventoryItems(data);
      }
    } catch (err) {
      console.error('Failed to fetch inventory:', err);
    }
  };

  const fetchCashAppBalance = async () => {
    try {
      const response = await fetch('/api/cashapp/balance');
      const data = await response.json();
      if (response.ok) {
        setCashAppBalance(data.balance || 0);
      }
    } catch (err) {
      console.error('Failed to fetch CashApp balance:', err);
    }
  };

  const fetchLosses = async () => {
    try {
      const [lossesRes, summaryRes] = await Promise.all([
        fetch('/api/losses'),
        fetch('/api/losses/summary')
      ]);
      const lossesData = await lossesRes.json();
      const summaryData = await summaryRes.json();
      if (lossesRes.ok) {
        setLosses(lossesData);
      }
      if (summaryRes.ok) {
        setLossesSummary(summaryData);
      }
    } catch (err) {
      console.error('Failed to fetch losses:', err);
    }
  };

  const fetchSessionDetails = async (session) => {
    setLoadingSessionDetails(true);
    setSelectedSession(session);
    setShowSessionDetails(true);

    try {
      const [ordersRes, summaryRes] = await Promise.all([
        fetch(`/api/orders/session/${session.id}`),
        fetch(`/api/orders/session/${session.id}/summary`)
      ]);

      const ordersData = await ordersRes.json();
      const summaryData = await summaryRes.json();

      if (ordersRes.ok) {
        setSessionOrders(ordersData);
      }
      if (summaryRes.ok) {
        setSessionDetailsData(summaryData);
      }
    } catch (err) {
      console.error('Failed to fetch session details:', err);
    } finally {
      setLoadingSessionDetails(false);
    }
  };

  const fetchInventoryTransactions = async () => {
    setLoadingTransactions(true);
    try {
      const response = await fetch('/api/inventory/transactions?limit=200');
      const data = await response.json();
      if (response.ok) {
        setInventoryTransactions(data);
      }
    } catch (err) {
      console.error('Failed to fetch inventory transactions:', err);
    } finally {
      setLoadingTransactions(false);
    }
  };

  const fetchProgramCharges = async () => {
    setLoadingCharges(true);
    try {
      const [chargesRes, summaryRes] = await Promise.all([
        fetch('/api/cashbox/program-charges?limit=100'),
        fetch('/api/cashbox/program-charges/summary')
      ]);
      const chargesData = await chargesRes.json();
      const summaryData = await summaryRes.json();

      if (chargesRes.ok) setProgramCharges(chargesData);
      if (summaryRes.ok) setProgramChargesSummary(summaryData);
    } catch (err) {
      console.error('Failed to fetch program charges:', err);
    } finally {
      setLoadingCharges(false);
    }
  };

  const fetchReimbursementData = async () => {
    setLoadingReimbursement(true);
    try {
      const [summaryRes, ledgerRes] = await Promise.all([
        fetch('/api/cashbox/reimbursement'),
        fetch('/api/cashbox/reimbursement/ledger?limit=50')
      ]);
      const summaryData = await summaryRes.json();
      const ledgerData = await ledgerRes.json();

      if (summaryRes.ok) setReimbursementData(summaryData);
      if (ledgerRes.ok) setReimbursementLedger(ledgerData);
    } catch (err) {
      console.error('Failed to fetch reimbursement data:', err);
    } finally {
      setLoadingReimbursement(false);
    }
  };

  const fetchInventoryLots = async (itemId) => {
    try {
      const response = await fetch(`/api/inventory/${itemId}/lots`);
      const data = await response.json();
      if (response.ok) {
        // Handle both old format (array) and new format ({lots, transactions})
        if (Array.isArray(data)) {
          setInventoryLots(data);
          setInventoryTransactions([]);
          setInventorySessionSales([]);
          setInventoryComponentUsage([]);
        } else {
          setInventoryLots(data.lots || []);
          setInventoryTransactions(data.transactions || []);
          setInventorySessionSales(data.sessionSales || []);
          setInventoryComponentUsage(data.componentUsage || []);
        }
      }
    } catch (err) {
      console.error('Failed to fetch inventory lots:', err);
    }
  };

  const fetchData = async () => {
    try {
      const [sessionsRes, programsRes, earningsRes, menuRes] = await Promise.all([
        fetch('/api/cashbox/sessions?limit=50'),
        fetch('/api/cashbox/programs'),
        fetch('/api/cashbox/programs/earnings'),
        fetch('/api/menu/all')
      ]);

      const sessionsData = await sessionsRes.json();
      const programsData = await programsRes.json();
      const earningsData = await earningsRes.json();
      const menuData = await menuRes.json();

      if (!sessionsRes.ok) throw new Error(sessionsData.error);
      if (!programsRes.ok) throw new Error(programsData.error);
      if (!earningsRes.ok) throw new Error(earningsData.error);
      if (!menuRes.ok) throw new Error(menuData.error);
      setSessions(sessionsData);
      setPrograms(programsData);
      setProgramsWithEarnings(earningsData);
      setMenuItems(menuData);

      if (programsData.length > 0 && !sessionProgramId) {
        setSessionProgramId(programsData[0].id.toString());
      }

      // Main cashbox edit values removed — no longer tracking main cashbox
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadgeClass = (status) => {
    switch (status) {
      case 'created': return 'pending';
      case 'active': return 'approved';
      case 'closed': return 'completed';
      case 'cancelled': return 'rejected';
      default: return '';
    }
  };

  const handleCreateSession = async (e) => {
    e.preventDefault();
    if (!sessionName.trim() || !sessionProgramId) return;

    setError('');
    setSuccess('');
    setCreatingSession(true);

    try {
      const response = await fetch('/api/cashbox/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: isTestSession ? `[PRACTICE] ${sessionName.trim()}` : sessionName.trim(),
          programId: parseInt(sessionProgramId),
          createdBy: 'admin',
          isTest: isTestSession
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to create session');
      }

      // Store session info and show start inventory screen
      setNewlyCreatedSessionId(data.sessionId);
      setShowSessionStartInventory(true);
      setSessionName('');
      setIsTestSession(false);
      fetchData();
    } catch (err) {
      setError(err.message);
    } finally {
      setCreatingSession(false);
    }
  };

  // Handle session start inventory completion
  const handleSessionStartInventoryComplete = (result) => {
    setShowSessionStartInventory(false);
    setNewlyCreatedSessionId(null);
    if (result.skipped) {
      setSuccess('Session started (inventory verification skipped)');
    } else {
      setSuccess(`Session started with inventory verified (${result.preciseItemsCount || 0} precise, ${result.bulkItemsCount || 0} bulk items)`);
    }
    fetchData();
  };

  // Handle cancellation of session start inventory
  const handleSessionStartInventorySkip = () => {
    setShowSessionStartInventory(false);
    setNewlyCreatedSessionId(null);
    setSuccess('Session created (ready to configure inventory later)');
  };

  const handleCancelSession = async (id) => {
    if (!window.confirm('Are you sure you want to cancel this session?')) {
      return;
    }

    setError('');
    setSuccess('');

    try {
      const response = await fetch(`/api/cashbox/sessions/${id}/cancel`, {
        method: 'POST'
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to cancel session');
      }

      setSuccess('Session cancelled.');
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddProgram = async (e) => {
    e.preventDefault();
    if (!newProgramName.trim()) return;

    setError('');
    setSuccess('');
    setAddingProgram(true);

    try {
      const response = await fetch('/api/cashbox/programs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newProgramName.trim() })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to add program');
      }

      setSuccess('Program added successfully!');
      setNewProgramName('');
      fetchData();
    } catch (err) {
      setError(err.message);
    } finally {
      setAddingProgram(false);
    }
  };

  const handleDeactivateProgram = async (id, name) => {
    if (!window.confirm(`Are you sure you want to deactivate "${name}"?`)) {
      return;
    }

    setError('');
    setSuccess('');

    try {
      const response = await fetch(`/api/cashbox/programs/${id}`, {
        method: 'DELETE'
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to deactivate program');
      }

      setSuccess('Program deactivated.');
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddMenuItem = async (e) => {
    e.preventDefault();
    if (!newItemName.trim()) return;

    setError('');
    setSuccess('');
    setAddingMenuItem(true);

    // Store values before resetting form
    const itemName = newItemName.trim();
    const itemPrice = newItemPrice;
    const itemType = newItemType;
    const needsIngredients = (newItemNeedsIngredients && newItemPrice) || itemType === 'composite';

    try {
      const isCategory = itemType === 'category';
      const requestBody = {
        name: itemName,
        price: isCategory ? null : (newItemPrice ? parseFloat(newItemPrice) : null),
        parentId: isCategory ? null : (newItemParentId ? parseInt(newItemParentId) : null),
        itemType: isCategory ? 'sellable' : itemType
      };

      // Add bulk ingredient fields if applicable
      if (itemType === 'bulk_ingredient') {
        requestBody.containerName = newItemContainerName || null;
        requestBody.servingsPerContainer = newItemServingsPerContainer ? parseInt(newItemServingsPerContainer) : null;
        requestBody.costPerContainer = newItemCostPerContainer ? parseFloat(newItemCostPerContainer) : null;
      }

      // Add unit cost for ingredients
      if (itemType === 'ingredient' || itemType === 'bulk_ingredient') {
        requestBody.unitCost = newItemUnitCost ? parseFloat(newItemUnitCost) : 0;
      }

      const response = await fetch('/api/menu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody)
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to add menu item');
      }

      setSuccess('Menu item added successfully!');
      // Reset all form fields
      setNewItemName('');
      setNewItemPrice('');
      setNewItemParentId('');
      setNewItemNeedsIngredients(false);
      setNewItemType('sellable');
      setNewItemContainerName('');
      setNewItemServingsPerContainer('');
      setNewItemCostPerContainer('');
      setNewItemUnitCost('');

      // If needs ingredients (composite), refresh data first then open composite editor
      if (needsIngredients && data.id) {
        await fetchData();
        openCompositeEditor({ id: data.id, name: itemName });
      } else if (itemType === 'ingredient' && data.id) {
        // Prompt to assign ingredient to a parent item
        await fetchData();
        try {
          const res = await fetch('/api/menu/flat');
          const allItems = await res.json();
          const parentCandidates = allItems.filter(i =>
            i.id !== data.id &&
            (i.item_type === 'sellable' || i.item_type === 'composite')
          );
          setIngredientParentItems(parentCandidates);
          setPendingIngredient({ id: data.id, name: itemName });
        } catch { /* ignore */ }
      } else {
        fetchData();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setAddingMenuItem(false);
    }
  };

  const handleDeactivateMenuItem = async (id, name) => {
    if (!window.confirm(`Are you sure you want to deactivate "${name}"? The item will be hidden but kept for records.`)) {
      return;
    }

    setError('');
    setSuccess('');

    try {
      const response = await fetch(`/api/menu/${id}`, {
        method: 'DELETE'
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to deactivate menu item');
      }

      setSuccess('Menu item deactivated.');
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteMenuItem = async (id, name) => {
    if (!window.confirm(`Are you sure you want to PERMANENTLY DELETE "${name}"? This cannot be undone!`)) {
      return;
    }

    setError('');
    setSuccess('');

    try {
      const response = await fetch(`/api/menu/${id}/permanent`, {
        method: 'DELETE'
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to delete menu item');
      }

      setSuccess('Menu item permanently deleted.');
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleReactivateMenuItem = async (id, name) => {
    setError('');
    setSuccess('');

    try {
      const response = await fetch(`/api/menu/${id}/reactivate`, {
        method: 'POST'
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to reactivate menu item');
      }

      setSuccess(`"${name}" has been reactivated.`);
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  const [defaultCogsMap, setDefaultCogsMap] = useState({});

  const startEditingMenuItem = async (item) => {
    setEditingMenuItemId(item.id);
    setEditMenuItemName(item.name);
    setEditMenuItemPrice(item.price !== null ? item.price.toString() : '');
    setEditMenuItemUnitCost(item.unit_cost ? item.unit_cost.toString() : '');
    setEditMenuItemTrackInventory(item.track_inventory !== 0);
    setEditMenuItemType(item.item_type || 'sellable');
    setEditMenuItemParentId(item.parent_id != null ? String(item.parent_id) : '');
    // Fetch default COGS from purchase history
    try {
      const res = await fetch(`/api/menu/${item.id}/default-cogs`);
      if (res.ok) {
        const data = await res.json();
        if (data.defaultCogs != null) {
          setDefaultCogsMap(prev => ({ ...prev, [item.id]: data.defaultCogs }));
        }
      }
    } catch { /* ignore */ }
  };

  const cancelEditingMenuItem = () => {
    setEditingMenuItemId(null);
    setEditMenuItemName('');
    setEditMenuItemPrice('');
    setEditMenuItemUnitCost('');
    setEditMenuItemTrackInventory(true);
    setEditMenuItemType('sellable');
    setEditMenuItemParentId('');
  };

  const handleUpdateMenuItem = async (id) => {
    if (!editMenuItemName.trim()) return;

    setError('');
    setSuccess('');

    try {
      // Update menu item (name, price)
      const response = await fetch(`/api/menu/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editMenuItemName.trim(),
          price: editMenuItemPrice ? parseFloat(editMenuItemPrice) : null,
          itemType: editMenuItemType
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to update menu item');
      }

      // Update inventory settings (unit cost, track inventory)
      const inventoryResponse = await fetch(`/api/menu/${id}/inventory`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          unitCost: parseFloat(editMenuItemUnitCost) || 0,
          trackInventory: editMenuItemTrackInventory
        })
      });

      if (!inventoryResponse.ok) {
        const invData = await inventoryResponse.json();
        throw new Error(invData.error || 'Failed to update inventory settings');
      }

      // Update category (parent) if changed
      const currentParentId = (() => {
        for (const mi of menuItems) {
          if (mi.id === id) return mi.parent_id;
          if (mi.subItems) {
            const sub = mi.subItems.find(s => s.id === id);
            if (sub) return sub.parent_id;
          }
        }
        return null;
      })();
      const newParentId = editMenuItemParentId ? parseInt(editMenuItemParentId) : null;
      if (newParentId !== currentParentId) {
        const parentRes = await fetch(`/api/menu/${id}/set-parent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ parentId: newParentId })
        });
        if (!parentRes.ok) {
          const parentData = await parentRes.json();
          throw new Error(parentData.error || 'Failed to update category');
        }
      }

      setSuccess('Menu item updated successfully!');
      const savedItemType = editMenuItemType;
      const savedItemId = id;
      const savedItemName = editMenuItemName;
      cancelEditingMenuItem();
      fetchData();

      // If changed to composite, open the component editor
      if (savedItemType === 'composite') {
        setTimeout(() => openCompositeEditor({ id: savedItemId, name: savedItemName }), 300);
      }

      // If changed to ingredient, prompt to pick which item it belongs to
      if (savedItemType === 'ingredient') {
        try {
          const res = await fetch('/api/menu/flat');
          const allItems = await res.json();
          const parentCandidates = allItems.filter(i =>
            i.id !== savedItemId &&
            (i.item_type === 'sellable' || i.item_type === 'composite')
          );
          setIngredientParentItems(parentCandidates);
          setPendingIngredient({ id: savedItemId, name: savedItemName });
        } catch { /* ignore */ }
      }
    } catch (err) {
      setError(err.message);
    }
  };

  // Quick price update from list view
  const handleQuickPriceUpdate = async (id, field, value) => {
    try {
      if (field === 'price') {
        const response = await fetch(`/api/menu/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ price: value ? parseFloat(value) : null })
        });
        if (!response.ok) throw new Error('Failed to update price');
      } else if (field === 'unitCost') {
        const response = await fetch(`/api/menu/${id}/inventory`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ unitCost: parseFloat(value) || 0 })
        });
        if (!response.ok) throw new Error('Failed to update unit cost');
      }
      setListEditPrices(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  // Composite item functions
  const openCompositeEditor = async (item) => {
    setEditingCompositeItem(item);
    setLoadingComponents(true);

    try {
      // Fetch current components for this item
      const componentsRes = await fetch(`/api/menu/${item.id}/components`);
      const componentsData = await componentsRes.json();
      setCompositeComponents(componentsData.map(c => ({
        componentItemId: c.component_item_id,
        componentName: c.component_name,
        quantity: c.quantity
      })));

      // Fetch all available items that can be components (items with price, not composite themselves)
      const allItemsRes = await fetch('/api/menu/flat');
      const allItems = await allItemsRes.json();
      // Filter out the current item and items that are already composite
      setAvailableComponents(allItems.filter(i => i.id !== item.id && !i.is_composite));
    } catch (err) {
      console.error('Failed to fetch components:', err);
      setError('Failed to load component data');
    } finally {
      setLoadingComponents(false);
    }
  };

  const closeCompositeEditor = () => {
    setEditingCompositeItem(null);
    setCompositeComponents([]);
    setAvailableComponents([]);
  };

  const addComponent = (componentItem) => {
    // Check if already added
    if (compositeComponents.find(c => c.componentItemId === componentItem.id)) {
      return;
    }
    // Auto-detect if it's a bulk ingredient
    const isBulk = componentItem.item_type === 'bulk_ingredient' || componentItem.is_supply === 1;
    setCompositeComponents([...compositeComponents, {
      componentItemId: componentItem.id,
      componentName: componentItem.name,
      componentType: componentItem.item_type || 'ingredient',
      quantity: isBulk ? null : 1,
      is_bulk: isBulk
    }]);
  };

  const removeComponent = (componentItemId) => {
    setCompositeComponents(compositeComponents.filter(c => c.componentItemId !== componentItemId));
  };

  const updateComponentQuantity = (componentItemId, quantity) => {
    setCompositeComponents(compositeComponents.map(c =>
      c.componentItemId === componentItemId
        ? { ...c, quantity: c.is_bulk ? null : Math.max(0.25, parseFloat(quantity) || 1) }
        : c
    ));
  };

  const toggleComponentBulk = (componentItemId) => {
    setCompositeComponents(compositeComponents.map(c =>
      c.componentItemId === componentItemId
        ? { ...c, is_bulk: !c.is_bulk, quantity: !c.is_bulk ? null : 1 }
        : c
    ));
  };

  const saveCompositeComponents = async () => {
    if (!editingCompositeItem) return;

    setError('');
    setSuccess('');

    try {
      const response = await fetch(`/api/menu/${editingCompositeItem.id}/components`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          components: compositeComponents.map(c => ({
            componentItemId: c.componentItemId,
            quantity: c.is_bulk ? null : c.quantity,
            is_bulk: c.is_bulk || false
          }))
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to save components');
      }

      setSuccess(`Components saved for "${editingCompositeItem.name}"`);
      closeCompositeEditor();
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  // Assign ingredient to a parent composite item
  const assignIngredientToParent = async (parentItem) => {
    if (!pendingIngredient) return;

    try {
      // Add ingredient as component of parent (append mode)
      const res = await fetch(`/api/menu/${parentItem.id}/components`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          components: [{ componentItemId: pendingIngredient.id, quantity: 1, is_bulk: false }],
          append: true
        })
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to assign ingredient');
      }

      // Set parent to composite type if not already
      if (parentItem.item_type !== 'composite') {
        await fetch(`/api/menu/${parentItem.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ itemType: 'composite' })
        });
      }

      setSuccess(`"${pendingIngredient.name}" added as ingredient of "${parentItem.name}"`);
      setPendingIngredient(null);
      setIngredientParentItems([]);
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  const cancelIngredientAssignment = () => {
    setPendingIngredient(null);
    setIngredientParentItems([]);
  };

  const startEditingProgram = (program) => {
    setEditingProgramId(program.id);
    setEditProgramName(program.name);
  };

  const cancelEditingProgram = () => {
    setEditingProgramId(null);
    setEditProgramName('');
  };

  const handleUpdateProgram = async (id) => {
    if (!editProgramName.trim()) return;

    setError('');
    setSuccess('');

    try {
      const response = await fetch(`/api/cashbox/programs/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: editProgramName.trim() })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to update program');
      }

      setSuccess('Program updated successfully!');
      cancelEditingProgram();
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  const openTransactionModal = (program) => {
    setTransactionProgramId(program.id);
    setTransactionType('deposit');
    setTransactionAmount('');
    setTransactionDescription('');
  };

  const closeTransactionModal = () => {
    setTransactionProgramId(null);
    setTransactionAmount('');
    setTransactionDescription('');
  };

  const handleProgramTransaction = async () => {
    if (!transactionAmount || parseFloat(transactionAmount) <= 0) {
      setError('Please enter a valid amount');
      return;
    }

    setError('');
    setSuccess('');

    try {
      const response = await fetch(`/api/cashbox/programs/${transactionProgramId}/transaction`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: transactionType,
          amount: parseFloat(transactionAmount),
          description: transactionDescription.trim() || null
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to process transaction');
      }

      setSuccess(transactionType === 'record_existing'
        ? `Recorded ${formatCurrency(data.amount)} of the existing balance. Balance unchanged: ${formatCurrency(data.newTotal)}`
        : `${transactionType === 'deposit' ? 'Deposit' : 'Withdrawal'} of ${formatCurrency(data.amount)} successful. New balance: ${formatCurrency(data.newTotal)}`);
      closeTransactionModal();
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  // Program log functions
  const openProgramLog = async (program) => {
    setLogProgramId(program.id);
    setLoadingLog(true);
    setProgramLog([]);

    try {
      const response = await fetch(`/api/cashbox/programs/${program.id}/earnings`);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to load log');
      }

      setProgramLog(data.earnings_history || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingLog(false);
    }
  };

  const closeProgramLog = () => {
    setLogProgramId(null);
    setProgramLog([]);
  };

  // Drag and drop handlers for menu items
  // parentId is passed for sub-items to identify their parent category
  const handleDragStart = (e, item, parentId = null) => {
    e.stopPropagation();
    const itemParentId = parentId !== null ? parentId : item.parent_id;
    setDraggedItem({ ...item, parent_id: itemParentId });
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e, item, parentId = null) => {
    e.preventDefault();
    e.stopPropagation();
    if (!draggedItem || draggedItem.id === item.id) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const height = rect.height;

    let position;
    const targetIsCategory = item.price === null;
    const isCollapsed = targetIsCategory && collapsedCategories.has(item.id);
    const targetIsSubItem = parentId !== null;
    const draggedIsCategory = draggedItem.price === null;

    // If dragging a category, never allow 'into' another category
    if (draggedIsCategory && targetIsCategory) {
      // Categories can only go before/after other categories, not into
      position = y < height / 2 ? 'before' : 'after';
    } else if (targetIsCategory && isCollapsed) {
      // Hovering over a collapsed category - always 'into'
      position = 'into';
    } else if (targetIsCategory && !targetIsSubItem) {
      // Expanded category - can drop into it or before/after
      if (y < height * 0.25) {
        position = 'before';
      } else if (y > height * 0.75) {
        position = 'after';
      } else {
        position = 'into';
      }
    } else {
      // Regular item - before or after
      position = y < height / 2 ? 'before' : 'after';
    }

    setDropIndicator({ itemId: item.id, position, parentId });
    setDragOverItem(item);
  };

  const handleDragLeave = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX;
    const y = e.clientY;
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
      setDragOverItem(null);
      setDropIndicator(null);
    }
  };

  const handleDrop = async (e, targetItem, targetParentId = null) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverItem(null);

    const currentDropIndicator = dropIndicator;
    setDropIndicator(null);

    if (!draggedItem || draggedItem.id === targetItem.id) {
      setDraggedItem(null);
      return;
    }

    const position = currentDropIndicator?.position || 'after';
    const draggedParentId = draggedItem.parent_id;
    const targetIsCategory = targetItem.price === null;
    const targetIsTopLevel = targetParentId === null && targetItem.parent_id === null;
    const draggedIsCategory = draggedItem.price === null;

    try {
      // Case 1: Dropping INTO a category (position is 'into')
      // Prevent categories from being nested inside other categories
      if (position === 'into' && targetIsCategory) {
        if (draggedIsCategory) {
          setError('Categories cannot be placed inside other categories');
          setDraggedItem(null);
          return;
        }

        await fetch(`/api/menu/${draggedItem.id}/set-parent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ parentId: targetItem.id })
        });
        fetchData();
        setDraggedItem(null);
        return;
      }

      // Case 2: Dragged item is a sub-item, dropping on a top-level item (promote to top level)
      if (draggedParentId !== null && targetIsTopLevel && !targetIsCategory) {
        // First promote to top level
        await fetch(`/api/menu/${draggedItem.id}/set-parent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ parentId: null })
        });

        // Then reorder
        const updatedItems = await fetch('/api/menu/all').then(r => r.json());
        const items = [...updatedItems];
        const dragIndex = items.findIndex(i => i.id === draggedItem.id);
        let dropIndex = items.findIndex(i => i.id === targetItem.id);

        if (dragIndex !== -1 && dropIndex !== -1) {
          items.splice(dragIndex, 1);
          dropIndex = items.findIndex(i => i.id === targetItem.id);
          if (position === 'after') dropIndex++;
          items.splice(dropIndex, 0, { ...draggedItem, parent_id: null });

          await fetch('/api/menu/reorder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items })
          });
        }
        fetchData();
        setDraggedItem(null);
        return;
      }

      // Case 3: Dropping a top-level item onto a sub-item (add to that category)
      if (draggedParentId === null && targetParentId !== null && !draggedIsCategory) {
        await fetch(`/api/menu/${draggedItem.id}/set-parent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ parentId: targetParentId })
        });
        fetchData();
        setDraggedItem(null);
        return;
      }

      // Case 4: Both items are sub-items of the same parent (reorder within category)
      if (draggedParentId !== null && targetParentId !== null && draggedParentId === targetParentId) {
        const parentItem = menuItems.find(item => item.id === draggedParentId);
        if (!parentItem || !parentItem.subItems) {
          setDraggedItem(null);
          return;
        }

        const subItems = [...parentItem.subItems];
        const dragIndex = subItems.findIndex(i => i.id === draggedItem.id);
        let dropIndex = subItems.findIndex(i => i.id === targetItem.id);

        if (dragIndex === -1 || dropIndex === -1) {
          setDraggedItem(null);
          return;
        }

        subItems.splice(dragIndex, 1);
        dropIndex = subItems.findIndex(i => i.id === targetItem.id);
        if (dropIndex === -1) {
          dropIndex = subItems.length;
        } else if (position === 'after') {
          dropIndex++;
        }
        subItems.splice(dropIndex, 0, { ...draggedItem });

        await fetch('/api/menu/reorder-subitems', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ parentId: draggedParentId, items: subItems })
        });
        fetchData();
        setDraggedItem(null);
        return;
      }

      // Case 5: Both are top-level items (reorder at top level)
      if (draggedParentId === null && targetIsTopLevel) {
        const items = [...menuItems];
        const dragIndex = items.findIndex(i => i.id === draggedItem.id);
        let dropIndex = items.findIndex(i => i.id === targetItem.id);

        if (dragIndex === -1 || dropIndex === -1) {
          setDraggedItem(null);
          return;
        }

        items.splice(dragIndex, 1);
        dropIndex = items.findIndex(i => i.id === targetItem.id);
        if (dropIndex === -1) {
          dropIndex = items.length;
        } else if (position === 'after') {
          dropIndex++;
        }
        items.splice(dropIndex, 0, draggedItem);

        await fetch('/api/menu/reorder', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items })
        });
        fetchData();
      }
    } catch (err) {
      setError('Failed to move/reorder items');
    }

    setDraggedItem(null);
  };

  // Toggle category collapse
  const toggleCategoryCollapse = (categoryId) => {
    setCollapsedCategories(prev => {
      const newSet = new Set(prev);
      if (newSet.has(categoryId)) {
        newSet.delete(categoryId);
      } else {
        newSet.add(categoryId);
      }
      return newSet;
    });
  };

  const handleDragEnd = () => {
    setDraggedItem(null);
    setDragOverItem(null);
    setDropIndicator(null);
  };

  // Save menu to CSV file on server
  const handleSaveMenuToCSV = async () => {
    setSavingCSV(true);
    setError('');
    setSuccess('');

    try {
      const response = await fetch('/api/menu/save-to-csv', {
        method: 'POST'
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to save menu to CSV');
      }

      setSuccess(data.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingCSV(false);
    }
  };

  // Download menu as CSV file
  const handleDownloadMenuCSV = () => {
    window.open('/api/menu/csv', '_blank');
  };

  const handleUpdateCashbox = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    try {
      const response = await fetch('/api/cashbox/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quarters: editQuarters,
          bills_1: editBills1,
          bills_5: editBills5,
          bills_10: editBills10,
          bills_20: editBills20,
          bills_50: editBills50,
          bills_100: editBills100
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to update cashbox');
      }

      setSuccess('Cashbox updated successfully!');
      setEditingCashbox(false);
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  // Purchase form handlers
  const handlePurchaseItemChange = (index, field, value) => {
    setPurchaseFormData(prev => {
      const newItems = [...prev.items];
      newItems[index] = { ...newItems[index], [field]: value };
      return { ...prev, items: newItems };
    });
  };

  // Select a menu item from the dropdown and auto-fill name + quantity
  const handleSelectPurchaseItem = async (index, menuItem) => {
    setPurchaseFormData(prev => {
      const newItems = [...prev.items];
      newItems[index] = {
        ...newItems[index],
        menuItemId: menuItem.id.toString(),
        itemName: menuItem.name,
        // Auto-fill from default_purchase_quantity if available
        quantity: menuItem.default_purchase_quantity || newItems[index].quantity || ''
      };
      return { ...prev, items: newItems };
    });
    // Clear search and close dropdown
    setPurchaseItemSearchQueries(prev => ({ ...prev, [index]: '' }));
    setPurchaseItemDropdownOpen(null);

    // Fetch last purchased quantity hint
    try {
      const response = await fetch(`/api/purchases/last-quantity/${menuItem.id}`);
      const data = await response.json();
      if (data.quantity) {
        setPurchaseItemHints(prev => ({
          ...prev,
          [index]: { lastQty: data.quantity, lastDate: data.purchase_date }
        }));
      }
    } catch (err) {
      console.error('Failed to fetch last quantity:', err);
    }
  };

  // Clear the menu item link
  const handleClearPurchaseItemLink = (index) => {
    setPurchaseFormData(prev => {
      const newItems = [...prev.items];
      newItems[index] = {
        ...newItems[index],
        menuItemId: '',
        itemName: ''
      };
      return { ...prev, items: newItems };
    });
    setPurchaseItemSearchQueries(prev => ({ ...prev, [index]: '' }));
  };

  // Filter items based on search query (flexible word matching)
  const getFilteredPurchaseItems = (searchQuery) => {
    const { sellableItems, supplyItems, ingredientItems } = getAllPurchaseItems();
    const query = (searchQuery || '').toLowerCase().trim();
    if (!query) return { sellableItems, supplyItems, ingredientItems };

    // Split query into words for flexible matching
    const queryWords = query.split(/\s+/).filter(w => w.length > 0);

    // Match if ALL query words appear anywhere in the item name
    const matchesAllWords = (itemName) => {
      const nameLower = itemName.toLowerCase();
      return queryWords.every(word => nameLower.includes(word));
    };

    return {
      sellableItems: sellableItems.filter(i => matchesAllWords(i.name)),
      supplyItems: supplyItems.filter(i => matchesAllWords(i.name)),
      ingredientItems: ingredientItems.filter(i => matchesAllWords(i.name))
    };
  };

  // Open quick create modal
  const openQuickCreateModal = (index, prefillName) => {
    setQuickCreateForIndex(index);
    setQuickCreateData({
      name: prefillName || '',
      itemType: 'menu',
      unitCost: '',
      quantity: '',
      price: '',
      componentOf: '',
      componentQuantity: '1'
    });
    setShowQuickCreateModal(true);
    setPurchaseItemDropdownOpen(null);
  };

  const addPurchaseItem = () => {
    setPurchaseFormData(prev => ({
      ...prev,
      items: [...prev.items, { menuItemId: '', itemName: '', quantity: '', lineTotal: '', crvPerUnit: '' }]
    }));
  };

  const removePurchaseItem = (index) => {
    if (purchaseFormData.items.length > 1) {
      setPurchaseFormData(prev => ({
        ...prev,
        items: prev.items.filter((_, i) => i !== index)
      }));
      // Clean up search queries and hints
      setPurchaseItemSearchQueries(prev => {
        const newQueries = { ...prev };
        delete newQueries[index];
        return newQueries;
      });
      setPurchaseItemHints(prev => {
        const newHints = { ...prev };
        delete newHints[index];
        return newHints;
      });
      // Clean up confirmed rows
      setConfirmedRows(prev => {
        const newSet = new Set(prev);
        newSet.delete(index);
        return newSet;
      });
    }
  };

  // Keyboard navigation handler for purchase rows
  const handlePurchaseKeyDown = (e, rowIndex) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (rowIndex < purchaseFormData.items.length - 1) {
          setFocusedRowIndex(rowIndex + 1);
          setTimeout(() => {
            purchaseRowRefs.current[rowIndex + 1]?.querySelector('input')?.focus();
          }, 0);
        } else {
          // At last row, add new row and focus it
          addPurchaseItem();
          setTimeout(() => {
            const newIndex = rowIndex + 1;
            setFocusedRowIndex(newIndex);
            purchaseRowRefs.current[newIndex]?.querySelector('input')?.focus();
          }, 50);
        }
        break;

      case 'ArrowUp':
        e.preventDefault();
        if (rowIndex > 0) {
          setFocusedRowIndex(rowIndex - 1);
          setTimeout(() => {
            purchaseRowRefs.current[rowIndex - 1]?.querySelector('input')?.focus();
          }, 0);
        }
        break;

      case 'Enter':
        // Don't trigger if inside a dropdown or if already handled by input
        if (purchaseItemDropdownOpen === rowIndex) return;
        e.preventDefault();
        // Confirm/lock current row
        if (!confirmedRows.has(rowIndex)) {
          setConfirmedRows(prev => new Set([...prev, rowIndex]));
        }
        // Move to next row
        if (rowIndex < purchaseFormData.items.length - 1) {
          setFocusedRowIndex(rowIndex + 1);
          setTimeout(() => {
            purchaseRowRefs.current[rowIndex + 1]?.querySelector('input')?.focus();
          }, 0);
        }
        break;

      case 'Escape':
        // Unlock row for editing
        setConfirmedRows(prev => {
          const newSet = new Set(prev);
          newSet.delete(rowIndex);
          return newSet;
        });
        break;

      default:
        break;
    }
  };

  // Duplicate a purchase row
  const duplicatePurchaseItem = (index) => {
    const itemToDuplicate = purchaseFormData.items[index];
    setPurchaseFormData(prev => ({
      ...prev,
      items: [
        ...prev.items.slice(0, index + 1),
        { ...itemToDuplicate },
        ...prev.items.slice(index + 1)
      ]
    }));
  };

  // Quick-add template - expand template into multiple rows
  const handleQuickAddTemplate = async (templateId) => {
    if (!templateId) return;
    try {
      const response = await fetch(`/api/purchase-templates/${templateId}/items`);
      const items = await response.json();
      if (response.ok && items.length > 0) {
        // Convert template items to purchase form items
        const newItems = items.map(item => ({
          menuItemId: item.menu_item_id ? item.menu_item_id.toString() : '',
          itemName: item.menu_item_name || item.item_name,
          quantity: (item.default_quantity || 1).toString(),
          lineTotal: '',
          crvPerUnit: ''
        }));
        // Add to existing items (replace first empty item or append)
        setPurchaseFormData(prev => {
          const existingItems = prev.items.filter(i => i.menuItemId || i.itemName || i.quantity || i.lineTotal);
          return {
            ...prev,
            items: [...existingItems, ...newItems]
          };
        });
      }
    } catch (err) {
      console.error('Failed to load template items:', err);
    }
  };

  // Save current items as a new template
  const handleSaveAsTemplate = async () => {
    if (!newTemplateName.trim()) {
      setError('Please enter a template name');
      return;
    }
    const validItems = purchaseFormData.items.filter(i => i.menuItemId || i.itemName);
    if (validItems.length === 0) {
      setError('Add some items first before saving as template');
      return;
    }
    try {
      const response = await fetch('/api/purchase-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newTemplateName.trim(),
          items: validItems.map(item => ({
            menuItemId: item.menuItemId ? parseInt(item.menuItemId) : null,
            itemName: item.itemName,
            defaultQuantity: parseInt(item.quantity) || 1
          }))
        })
      });
      const data = await response.json();
      if (response.ok) {
        setSuccess(`Template "${newTemplateName}" created!`);
        setNewTemplateName('');
        setShowCreateTemplateModal(false);
        fetchPurchaseTemplates();
      } else {
        setError(data.error || 'Failed to create template');
      }
    } catch (err) {
      setError('Failed to create template');
    }
  };

  // Delete a template
  const handleDeleteTemplate = async (templateId) => {
    if (!window.confirm('Delete this template?')) return;
    try {
      const response = await fetch(`/api/purchase-templates/${templateId}`, { method: 'DELETE' });
      if (response.ok) {
        fetchPurchaseTemplates();
      }
    } catch (err) {
      console.error('Failed to delete template:', err);
    }
  };

  // Load purchase for editing
  const loadPurchaseForEdit = async (purchaseId) => {
    setLoadingPurchaseDetails(true);
    try {
      const response = await fetch(`/api/purchases/${purchaseId}`);
      const data = await response.json();
      if (response.ok) {
        setEditingPurchaseId(purchaseId);
        setEditingPurchaseData({
          vendor: data.vendor || '',
          purchaseDate: data.purchase_date,
          items: data.items.map(item => ({
            id: item.id,
            menuItemId: item.menu_item_id ? item.menu_item_id.toString() : '',
            itemName: item.item_name || item.menu_item_name || '',
            quantity: item.quantity.toString(),
            lineTotal: item.line_total.toString(),
            crvPerUnit: (item.crv_per_unit || 0).toString(),
            chargeProgramId: item.charge_program_id ? item.charge_program_id.toString() : ''
          })),
          tax: data.tax.toString(),
          deliveryFee: data.delivery_fee.toString(),
          otherFees: data.other_fees.toString(),
          notes: data.notes || ''
        });
      } else {
        setError(data.error || 'Failed to load purchase details');
      }
    } catch (err) {
      setError('Failed to load purchase details');
    } finally {
      setLoadingPurchaseDetails(false);
    }
  };

  // Update existing purchase
  const handleUpdatePurchase = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    const unchargedEdit = missingSupplyPrograms(editingPurchaseData.items);
    if (unchargedEdit.length) {
      setError(`Pick which program pays for: ${unchargedEdit.join(', ')}`);
      return;
    }
    if (!confirmReceiptCosts(editingPurchaseData.items, menuItems)) return;
    setSubmittingPurchase(true);

    try {
      const response = await fetch(`/api/purchases/${editingPurchaseId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendor: editingPurchaseData.vendor,
          purchaseDate: editingPurchaseData.purchaseDate,
          items: editingPurchaseData.items.map(item => ({
            menuItemId: item.menuItemId ? parseInt(item.menuItemId) : null,
            itemName: item.itemName,
            quantity: parseInt(item.quantity) || 1,
            lineTotal: parseFloat(item.lineTotal) || 0,
            crvPerUnit: parseFloat(item.crvPerUnit) || 0,
            chargeProgramId: item.chargeProgramId ? parseInt(item.chargeProgramId) : null
          })),
          tax: editingPurchaseData.tax,
          deliveryFee: editingPurchaseData.deliveryFee,
          otherFees: editingPurchaseData.otherFees,
          notes: editingPurchaseData.notes
        })
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error);

      setSuccess('Purchase updated successfully');
      setEditingPurchaseId(null);
      setEditingPurchaseData(null);
      fetchPurchases();
      fetchData();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmittingPurchase(false);
    }
  };

  // Edit purchase item change handler
  const handleEditPurchaseItemChange = (index, field, value) => {
    setEditingPurchaseData(prev => {
      const newItems = [...prev.items];
      newItems[index] = { ...newItems[index], [field]: value };
      return { ...prev, items: newItems };
    });
  };

  // Add item to editing purchase
  const addEditPurchaseItem = () => {
    setEditingPurchaseData(prev => ({
      ...prev,
      items: [...prev.items, { menuItemId: '', itemName: '', quantity: '', lineTotal: '', crvPerUnit: '' }]
    }));
  };

  // Remove item from editing purchase
  const removeEditPurchaseItem = (index) => {
    if (editingPurchaseData.items.length > 1) {
      setEditingPurchaseData(prev => ({
        ...prev,
        items: prev.items.filter((_, i) => i !== index)
      }));
    }
  };

  // Refresh inventory data
  const refreshInventoryData = async () => {
    setRefreshingInventory(true);
    try {
      const response = await fetch('/api/inventory');
      const data = await response.json();
      if (response.ok) {
        setInventoryItems(data);
      }
    } catch (err) {
      console.error('Failed to refresh inventory:', err);
    } finally {
      setRefreshingInventory(false);
    }
  };

  // Handle inventory verification save
  const handleSaveVerification = async (verificationData) => {
    setSavingVerification(true);
    setError('');
    try {
      const response = await fetch('/api/inventory/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(verificationData)
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to save verification');
      }

      setSuccess(`Verified ${data.itemsVerified} item(s). ${data.discrepancyCount > 0 ? `${data.discrepancyCount} discrepancies found.` : 'All counts matched!'}`);
      setShowVerificationModal(false);
      refreshInventoryData();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingVerification(false);
    }
  };

  const resetPurchaseForm = () => {
    clearPurchaseDraft();
    setPurchaseDraftSavedAt(null);
    setPurchaseFormData(emptyPurchaseForm());
    setShowPurchaseForm(false);
    setFocusedRowIndex(null);
    setConfirmedRows(new Set());
    setPurchaseItemHints({});
  };

  // Closing the window keeps what was typed; it is restored on reopen.
  const closePurchaseForm = () => {
    setShowPurchaseForm(false);
    setPurchaseItemDropdownOpen(null);
  };

  // Supplies are paid by a program out of its profit (server/utils/supplyCharges.js)
  const supplyItemFor = (menuItemId) => {
    if (!menuItemId) return null;
    const it = indexMenuItems(menuItems).get(parseInt(menuItemId));
    return it && it.is_supply && it.item_type !== 'bulk_ingredient' ? it : null;
  };
  const missingSupplyPrograms = (lines) =>
    (lines || []).filter((l) => supplyItemFor(l.menuItemId) && !l.chargeProgramId)
      .map((l) => l.itemName || supplyItemFor(l.menuItemId).name);
  const renderSupplyProgramPicker = (line, onChange) => {
    if (!supplyItemFor(line.menuItemId)) return null;
    return (
      <select
        className="input"
        value={line.chargeProgramId || ''}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        style={{ marginTop: '4px', fontSize: '12px', padding: '4px 6px', borderColor: line.chargeProgramId ? undefined : 'var(--color-warning)' }}
        title="Supplies are paid for by a program out of its profit"
      >
        <option value="">Charge to program...</option>
        {programs.filter((p) => p.active !== 0).map((p) => (
          <option key={p.id} value={p.id}>{p.name}</option>
        ))}
      </select>
    );
  };

  // Inline list of receipt lines whose cost per item looks wrong (Qty entered as packs)
  const renderCostWarnings = (lines) => {
    const warnings = checkReceiptLines(lines, menuItems);
    if (warnings.length === 0) return null;
    return (
      <div role="alert" style={{ background: 'var(--color-bg-input)', color: 'var(--color-text)', border: '1px solid var(--color-warning)', borderLeft: '4px solid var(--color-warning)', borderRadius: '6px', padding: '8px 12px', margin: '8px 0', fontSize: '13px' }}>
        {warnings.map((w) => <div key={w}>⚠ {w}</div>)}
      </div>
    );
  };

  const discardPurchaseDraft = () => {
    if (!isPurchaseFormEmpty(purchaseFormData) &&
        !window.confirm('Discard this purchase entry? Everything typed into it will be lost.')) return;
    resetPurchaseForm();
  };

  // Auto-save the receipt in progress as it is typed
  useEffect(() => {
    savePurchaseDraft(purchaseFormData);
    setPurchaseDraftSavedAt(isPurchaseFormEmpty(purchaseFormData) ? null : new Date().toISOString());
  }, [purchaseFormData]);

  const fetchPendingCogsSessions = async () => {
    try {
      const res = await fetch('/api/orders/pending-cogs/sessions');
      if (res.ok) {
        const data = await res.json();
        setPendingCogsSessions(data);
      }
    } catch { /* ignore */ }
  };

  const handleRecalculateCogs = async (sessionId) => {
    setRecalculatingCogs(sessionId);
    try {
      const res = await fetch(`/api/orders/recalculate-cogs/${sessionId}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Recalculation failed');
      setSuccess(`COGS recalculated: ${data.updated} orders updated, ${formatCurrency(data.totalCogsAdded)} total COGS added`);
      fetchPendingCogsSessions();
    } catch (err) {
      setError(err.message);
    } finally {
      setRecalculatingCogs(null);
    }
  };

  const handleSubmitPurchase = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    // Check for unlinked items and warn
    const unlinkedItems = purchaseFormData.items.filter(i => !i.menuItemId && i.itemName);
    if (unlinkedItems.length > 0) {
      const itemNames = unlinkedItems.map(i => i.itemName).join(', ');
      const confirmed = window.confirm(
        `${unlinkedItems.length} item(s) are not linked to inventory and won't update stock:\n\n${itemNames}\n\nContinue anyway?`
      );
      if (!confirmed) return;
    }

    const uncharged = missingSupplyPrograms(purchaseFormData.items);
    if (uncharged.length) {
      setError(`Pick which program pays for: ${uncharged.join(', ')}`);
      return;
    }
    if (!confirmReceiptCosts(purchaseFormData.items, menuItems)) return;

    setSubmittingPurchase(true);

    try {
      // Prepare items with proper naming (including CRV)
      const items = purchaseFormData.items.map(item => ({
        menuItemId: item.menuItemId ? parseInt(item.menuItemId) : null,
        itemName: item.itemName || (item.menuItemId ? menuItems.find(m => m.id === parseInt(item.menuItemId))?.name : 'Unknown Item'),
        quantity: parseInt(item.quantity) || 1,
        lineTotal: parseFloat(item.lineTotal) || 0,
        crvPerUnit: parseFloat(item.crvPerUnit) || 0,
        chargeProgramId: item.chargeProgramId ? parseInt(item.chargeProgramId) : null
      }));

      const response = await fetch('/api/purchases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendor: purchaseFormData.vendor,
          purchaseDate: purchaseFormData.purchaseDate,
          items,
          tax: purchaseFormData.tax,
          deliveryFee: purchaseFormData.deliveryFee,
          otherFees: purchaseFormData.otherFees,
          notes: purchaseFormData.notes,
          createdBy: user?.name || 'admin'
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to create purchase');
      }

      setSuccess(`Purchase created! Total: ${formatCurrency(data.total)} (${data.overheadPercent}% overhead distributed)`);
      resetPurchaseForm();
      fetchPurchases();
      fetchData(); // Refresh menu items to show updated quantities
      fetchPendingCogsSessions(); // Check if any sessions need COGS recalculation
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmittingPurchase(false);
    }
  };

  // Quick create a new inventory item from purchase entry
  const handleQuickCreateItem = async (e) => {
    e.preventDefault();
    setError('');

    const { itemType, name, price, unitCost, componentOf, componentQuantity } = quickCreateData;

    // Validation based on item type
    if (itemType === 'menu' && !price) {
      setError('Price is required for menu items');
      return;
    }
    if (itemType === 'component' && !componentOf) {
      setError('Please select which item this is a component of');
      return;
    }

    setQuickCreateLoading(true);
    try {
      // Determine price and flags based on item type
      let itemPrice = null;
      let isSupply = false;
      let isLiquid = false;

      switch (itemType) {
        case 'menu':
          itemPrice = parseFloat(price) || 0;
          break;
        case 'supply':
          isSupply = true;
          break;
        case 'component':
          // Component can optionally have a price if sold separately
          itemPrice = price ? parseFloat(price) : null;
          break;
        case 'producer':
          // Producer items use fill percentage tracking (is_liquid flag)
          isLiquid = true;
          break;
        default:
          break;
      }

      // Create the menu item
      const response = await fetch('/api/menu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          price: itemPrice,
          isSupply: isSupply
        })
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to create item');
      }

      const newItemId = data.id;

      // Update inventory settings
      const inventoryUpdate = {
        trackInventory: true
      };
      if (unitCost) {
        inventoryUpdate.unitCost = parseFloat(unitCost) || 0;
      }
      if (isLiquid) {
        inventoryUpdate.isLiquid = true;
        inventoryUpdate.fillPercentage = 100;
      }

      if (unitCost || isLiquid) {
        await fetch(`/api/menu/${newItemId}/inventory`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(inventoryUpdate)
        });
      }

      // If component type, link to parent menu item
      if (itemType === 'component' && componentOf) {
        const qty = parseFloat(componentQuantity) || 1;
        await fetch(`/api/menu/${componentOf}/components`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            components: [{ componentItemId: newItemId, quantity: qty }],
            append: true
          })
        });
        // Mark the parent as composite
        await fetch(`/api/menu/${componentOf}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isComposite: true })
        });
      }

      // Refresh menu items
      await fetchData();

      // Select the new item in the purchase form
      if (quickCreateForIndex !== null) {
        handleSelectPurchaseItem(quickCreateForIndex, { id: newItemId, name: name.trim() });
      }

      // Close modal and reset
      setShowQuickCreateModal(false);
      setQuickCreateData({ name: '', itemType: 'menu', unitCost: '', quantity: '', price: '', componentOf: '', componentQuantity: '1' });
      setQuickCreateForIndex(null);

      // Success message based on type
      let successMsg = `Item "${name.trim()}" created`;
      if (itemType === 'component') {
        successMsg += ' and linked as component';
      } else if (itemType === 'producer') {
        successMsg += ' (producer - link to items in Menu management)';
      }
      setSuccess(successMsg);

    } catch (err) {
      setError(err.message);
    } finally {
      setQuickCreateLoading(false);
    }
  };

  const handleDeletePurchase = async (id) => {
    if (!window.confirm('Are you sure you want to delete this purchase? This will reverse inventory changes.')) {
      return;
    }

    setError('');
    setSuccess('');

    try {
      const response = await fetch(`/api/purchases/${id}`, {
        method: 'DELETE'
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to delete purchase');
      }

      setSuccess('Purchase deleted and inventory reversed.');
      fetchPurchases();
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  // Stock update handlers
  const resetStockUpdateForm = () => {
    setStockUpdateData({
      menuItemId: '',
      quantity: '',
      unitCost: '',
      notes: ''
    });
    setShowStockUpdateForm(false);
  };

  const handleSubmitStockUpdate = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    try {
      const response = await fetch('/api/purchases/stock-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          menuItemId: parseInt(stockUpdateData.menuItemId),
          quantity: parseInt(stockUpdateData.quantity),
          unitCost: parseFloat(stockUpdateData.unitCost) || 0,
          notes: stockUpdateData.notes,
          createdBy: user?.name || 'admin'
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to update stock');
      }

      setSuccess(`Stock updated! Added ${data.quantity} units. (Non-reimbursable)`);
      resetStockUpdateForm();
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  // Calculate purchase subtotal for display
  const calculatePurchaseSubtotal = () => {
    return purchaseFormData.items.reduce((sum, item) => sum + (parseFloat(item.lineTotal) || 0), 0);
  };

  const calculatePurchaseCrv = () => {
    return purchaseFormData.items.reduce((sum, item) => {
      const qty = parseInt(item.quantity) || 0;
      const crv = parseFloat(item.crvPerUnit) || 0;
      return sum + (crv * qty);
    }, 0);
  };

  const calculatePurchaseTotal = () => {
    const subtotal = calculatePurchaseSubtotal();
    const crv = calculatePurchaseCrv();
    const tax = parseFloat(purchaseFormData.tax) || 0;
    const deliveryFee = parseFloat(purchaseFormData.deliveryFee) || 0;
    const otherFees = parseFloat(purchaseFormData.otherFees) || 0;
    return subtotal + crv + tax + deliveryFee + otherFees;
  };

  // Profit distribution handlers
  const handleOpenDistribute = async (session) => {
    setSelectedSession(session);
    // Initialize with even split
    const profit = session.profit || 0;
    const evenSplit = programs.length > 0 ? Math.floor(profit / programs.length * 100) / 100 : 0;
    const amounts = {};
    programs.forEach(p => {
      amounts[p.id] = evenSplit;
    });
    setDistributionAmounts(amounts);
    setShowDistributeModal(true);
  };

  const handleDistributionChange = (programId, value) => {
    setDistributionAmounts(prev => ({
      ...prev,
      [programId]: parseFloat(value) || 0
    }));
  };

  const getTotalDistribution = () => {
    return Object.values(distributionAmounts).reduce((sum, amt) => sum + (parseFloat(amt) || 0), 0);
  };

  const handleSubmitDistribution = async () => {
    if (!selectedSession) return;
    setError('');
    setSuccess('');

    const distributions = Object.entries(distributionAmounts)
      .filter(([_, amount]) => amount > 0)
      .map(([programId, amount]) => ({
        programId: parseInt(programId),
        amount: parseFloat(amount)
      }));

    if (distributions.length === 0) {
      setError('Please enter at least one distribution amount');
      return;
    }

    try {
      const response = await fetch(`/api/cashbox/sessions/${selectedSession.id}/distribute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          distributions,
          distributedBy: user?.name || 'admin'
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to distribute profit');
      }

      setSuccess('Profit distributed successfully!');
      setShowDistributeModal(false);
      setSelectedSession(null);
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  const fetchSessionDistributions = async (sessionId) => {
    try {
      const response = await fetch(`/api/cashbox/sessions/${sessionId}/distributions`);
      const data = await response.json();
      if (response.ok) {
        setSessionDistributions(prev => ({ ...prev, [sessionId]: data }));
      }
    } catch (err) {
      console.error('Failed to fetch distributions:', err);
    }
  };

  // CashApp withdrawal handler
  const handleCashAppWithdraw = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const amount = parseFloat(withdrawAmount);
    if (!amount || amount <= 0) {
      setError('Please enter a valid amount');
      return;
    }
    if (amount > cashAppBalance) {
      setError('Amount exceeds available balance');
      return;
    }

    try {
      const response = await fetch('/api/cashapp/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount,
          notes: 'Manual withdrawal',
          withdrawnBy: user?.name || 'admin'
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to withdraw');
      }

      setSuccess(`Withdrew ${formatCurrency(amount)} from CashApp. New balance: ${formatCurrency(data.newBalance)}`);
      setCashAppBalance(data.newBalance);
      setWithdrawAmount('');
      setShowWithdrawModal(false);
    } catch (err) {
      setError(err.message);
    }
  };

  // Loss handlers
  const handleAddLoss = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const amount = parseFloat(lossFormData.amount);
    if (!amount || amount <= 0) {
      setError('Please enter a valid amount');
      return;
    }

    try {
      const response = await fetch('/api/losses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: lossFormData.sessionId || null,
          programId: lossFormData.programId || null,
          lossType: lossFormData.lossType,
          amount,
          description: lossFormData.description,
          recordedBy: user?.name || 'admin'
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to record loss');
      }

      setSuccess('Loss recorded successfully');
      setShowAddLossForm(false);
      setLossFormData({
        sessionId: '',
        programId: '',
        lossType: 'spoilage',
        amount: '',
        description: ''
      });
      fetchLosses();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteLoss = async (lossId) => {
    if (!window.confirm('Are you sure you want to delete this loss record?')) return;

    try {
      const response = await fetch(`/api/losses/${lossId}`, {
        method: 'DELETE'
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to delete loss');
      }

      setSuccess('Loss record deleted');
      fetchLosses();
    } catch (err) {
      setError(err.message);
    }
  };

  const getLossTypeLabel = (type) => {
    const labels = {
      'cash_discrepancy': 'Cash Discrepancy',
      'inventory_discrepancy': 'Inventory Discrepancy',
      'spoilage': 'Spoilage',
      'other': 'Other'
    };
    return labels[type] || type;
  };

  // Report handlers
  const fetchReportSummary = async () => {
    setLoadingReport(true);
    try {
      let url = '/api/reports/summary';
      const params = new URLSearchParams();
      if (reportStartDate) params.append('startDate', reportStartDate);
      if (reportEndDate) params.append('endDate', reportEndDate);
      if (params.toString()) url += '?' + params.toString();

      const response = await fetch(url);
      const contentType = response.headers.get('content-type') || '';
      if (response.ok && contentType.includes('application/json')) {
        const data = await response.json();
        setReportSummary(data);
      }
    } catch (err) {
      console.error('Failed to fetch report summary:', err);
    } finally {
      setLoadingReport(false);
    }
    // Also refresh the report preview if one is selected
    if (selectedReport) {
      fetchReportData(selectedReport);
    }
  };

  const handleReportSortChange = (value) => {
    setReportSortBy(value);
    if (selectedReport === 'top-items') {
      fetchReportData('top-items', value);
    }
  };

  const downloadReport = (reportType) => {
    const token = localStorage.getItem('token');
    let url = `/api/reports/${reportType}?format=csv`;
    if (token) url += `&token=${encodeURIComponent(token)}`;
    if (reportStartDate) url += `&startDate=${reportStartDate}`;
    if (reportEndDate) url += `&endDate=${reportEndDate}`;
    if (reportSessionFilter && ['sessions', 'orders', 'session-sales', 'reimbursement'].includes(reportType)) {
      url += `&sessionId=${reportSessionFilter}`;
    }
    if (reportProgramFilter && ['programs', 'losses', 'top-items'].includes(reportType)) {
      url += `&programId=${reportProgramFilter}`;
    }
    if (reportType === 'top-items') {
      url += `&sortBy=${reportSortBy}`;
    }
    window.open(url, '_blank');
  };

  const fetchReportData = async (reportType, sortOverride) => {
    if (!reportType) return;
    setLoadingReportData(true);
    try {
      const params = new URLSearchParams();
      if (reportStartDate) params.append('startDate', reportStartDate);
      if (reportEndDate) params.append('endDate', reportEndDate);
      if (reportSessionFilter && ['sessions', 'orders', 'session-sales', 'reimbursement'].includes(reportType)) {
        params.append('sessionId', reportSessionFilter);
      }
      if (reportProgramFilter && ['programs', 'losses', 'top-items'].includes(reportType)) {
        params.append('programId', reportProgramFilter);
      }
      if (reportType === 'top-items') {
        params.append('sortBy', sortOverride || reportSortBy);
      }
      let url = `/api/reports/${reportType}`;
      if (params.toString()) url += '?' + params.toString();

      const response = await fetch(url);
      const contentType = response.headers.get('content-type') || '';
      if (response.ok && contentType.includes('application/json')) {
        const data = await response.json();
        // Reimbursement endpoint returns { entries, summary } instead of flat array
        setReportData(Array.isArray(data) ? data : (data.entries || []));
      }
    } catch (err) {
      console.error('Failed to fetch report data:', err);
    } finally {
      setLoadingReportData(false);
    }
  };

  // Get sellable menu items (excludes composites - they need ingredients, not direct purchase)
  const getSellableMenuItems = () => {
    const items = [];
    menuItems.forEach(item => {
      if (item.price !== null && item.active && !item.is_supply && !item.is_composite) {
        items.push(item);
      }
      if (item.subItems) {
        item.subItems.forEach(sub => {
          if (sub.price !== null && sub.active && !sub.is_supply && !sub.is_composite) {
            items.push(sub);
          }
        });
      }
    });
    return items;
  };

  // Get all items including supplies for purchase entry (excludes composites)
  const getAllPurchaseItems = () => {
    const sellableItems = [];
    const supplyItems = [];
    const ingredientItems = [];
    menuItems.forEach(item => {
      if (item.is_supply) {
        supplyItems.push({ ...item, category: 'supply' });
      } else if (item.price !== null && item.active && !item.is_composite) {
        sellableItems.push({ ...item, category: 'sellable' });
      } else if (item.price === null && !item.is_supply && item.active) {
        // Component/ingredient items without a price (not sold separately)
        ingredientItems.push({ ...item, category: 'ingredient' });
      }
      if (item.subItems) {
        item.subItems.forEach(sub => {
          if (sub.is_supply) {
            supplyItems.push({ ...sub, category: 'supply' });
          } else if (sub.price !== null && sub.active && !sub.is_composite) {
            sellableItems.push({ ...sub, category: 'sellable' });
          } else if (sub.price === null && !sub.is_supply && sub.active) {
            ingredientItems.push({ ...sub, category: 'ingredient' });
          }
        });
      }
    });
    return { sellableItems, supplyItems, ingredientItems, all: [...sellableItems, ...supplyItems, ...ingredientItems] };
  };

  // Menu organization - filter items by category with counts
  const getFilteredMenuItems = useMemo(() => {
    const flatMenuItems = [];

    // Flatten menuItems including subitems
    menuItems.forEach(item => {
      flatMenuItems.push(item);
      if (item.subItems) {
        flatMenuItems.push(...item.subItems);
      }
    });

    // Helper to determine category based on item_type
    const determineCategory = (item) => {
      // Use item_type if available (from Phase 1 migration)
      if (item.item_type) {
        return item.item_type;
      }
      // Fallback to old logic for backwards compatibility
      if (item.is_supply === 1) return 'bulk_ingredient';
      if (item.is_composite === 1) return 'composite';
      if (item.price !== null) return 'sellable';
      return 'ingredient';
    };

    const filtered = {
      sellable: [],
      composite: [],
      ingredient: [],
      bulk_ingredient: [],
      all: []
    };

    flatMenuItems.forEach(item => {
      const category = determineCategory(item);
      const itemWithCategory = { ...item, category };

      // Add to 'all' regardless of tab
      if (category) {
        filtered.all.push(itemWithCategory);
      }

      // Add to specific category
      if (category === 'sellable') {
        filtered.sellable.push(itemWithCategory);
      } else if (category === 'composite') {
        filtered.composite.push(itemWithCategory);
      } else if (category === 'ingredient') {
        filtered.ingredient.push(itemWithCategory);
      } else if (category === 'bulk_ingredient') {
        filtered.bulk_ingredient.push(itemWithCategory);
      }
    });

    // Return the appropriate array based on active tab
    switch (activeMenuTab) {
      case 'sellable': return filtered.sellable;
      case 'composite': return filtered.composite;
      case 'ingredients': return filtered.ingredient;
      case 'bulk': return filtered.bulk_ingredient;
      case 'all':
      default: return filtered.all;
    }
  }, [menuItems, activeMenuTab]);

  // Get counts for each menu category
  const getMenuCategoryCounts = useMemo(() => {
    const flatMenuItems = [];

    menuItems.forEach(item => {
      flatMenuItems.push(item);
      if (item.subItems) {
        flatMenuItems.push(...item.subItems);
      }
    });

    const counts = {
      sellable: 0,
      composite: 0,
      ingredients: 0,
      bulk: 0,
      all: 0
    };

    flatMenuItems.forEach(item => {
      // Use item_type if available
      const itemType = item.item_type || (
        item.is_supply === 1 ? 'bulk_ingredient' :
        item.is_composite === 1 ? 'composite' :
        item.price !== null ? 'sellable' : 'ingredient'
      );

      counts.all++;

      switch (itemType) {
        case 'sellable':
          counts.sellable++;
          break;
        case 'composite':
          counts.composite++;
          break;
        case 'ingredient':
          counts.ingredients++;
          break;
        case 'bulk_ingredient':
          counts.bulk++;
          break;
        default:
          break;
      }
    });

    return counts;
  }, [menuItems]);

  // Inventory handlers
  const handleViewLots = (item) => {
    setSelectedInventoryItem(item);
    fetchInventoryLots(item.id);
  };

  const handleCloseLotsView = () => {
    setSelectedInventoryItem(null);
    setInventoryLots([]);
  };

  const handleOpenAdjustment = (item) => {
    setSelectedInventoryItem(item);
    setShowAdjustmentForm(true);
    setAdjustmentData({
      adjustmentType: 'lost',
      quantity: '',
      notes: ''
    });
  };

  // Mark liquid item usage (percentage)
  const handleMarkUsage = async (itemId, usagePercent) => {
    try {
      const response = await fetch(`/api/inventory/${itemId}/mark-usage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          usagePercent,
          createdBy: user?.name || 'admin'
        })
      });
      const data = await response.json();
      if (response.ok) {
        setSuccess(`Usage marked: ${usagePercent}%${data.quantityDecremented ? ' (jar emptied)' : ''}`);
      } else {
        setError(data.error || 'Failed to mark usage');
      }
    } catch (err) {
      setError('Failed to mark usage');
    }
  };

  // Toggle liquid tracking for an item
  const handleToggleLiquid = async (itemId, isLiquid) => {
    try {
      const response = await fetch(`/api/inventory/${itemId}/liquid`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isLiquid })
      });
      if (!response.ok) {
        const data = await response.json();
        setError(data.error || 'Failed to update item');
      }
    } catch (err) {
      setError('Failed to update item');
    }
  };

  const handleCloseAdjustment = () => {
    setShowAdjustmentForm(false);
    setSelectedInventoryItem(null);
    setAdjustmentData({
      adjustmentType: 'lost',
      quantity: '',
      notes: ''
    });
  };

  const handleSubmitAdjustment = async (e) => {
    e.preventDefault();
    if (!selectedInventoryItem) return;

    setError('');
    setSuccess('');

    try {
      const response = await fetch(`/api/inventory/${selectedInventoryItem.id}/adjust`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adjustmentType: adjustmentData.adjustmentType,
          quantity: adjustmentData.adjustmentType === 'count_adjustment'
            ? parseInt(adjustmentData.quantity)
            : -Math.abs(parseInt(adjustmentData.quantity)),
          notes: adjustmentData.notes,
          createdBy: user?.name || 'admin'
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to adjust inventory');
      }

      setSuccess(`Inventory adjusted: ${data.adjustmentType} - ${Math.abs(data.quantityChange)} units`);
      handleCloseAdjustment();
      fetchInventory();
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) {
    return (
      <div>
        <Navbar />
        <div className="admin-table-layout">
          <p style={{ color: 'var(--color-primary)' }}>Loading...</p>
        </div>
      </div>
    );
  }

  // Get parent items (items with no price) for sub-menu selection
  const parentItems = menuItems.filter(item => item.price === null && item.parent_id === null && !['ingredient', 'bulk_ingredient', 'composite'].includes(item.item_type));

  // Navigation helper
  const navigateTo = (section, subSection = null) => {
    setActiveSection(section);
    setActiveSubSection(subSection);
    // Map to legacy tabs for content rendering
    const tabMap = {
      'dashboard': 'sessions',
      'sessions-active': 'sessions',
      'sessions-history': 'history',
      'inventory-stock': 'inventory',
      'inventory-lots': 'inventory',
      'inventory-movements': 'inventory',
      'inventory-count': 'inventory',
      'purchases-history': 'purchases',
      'purchases-new': 'purchases',
      'purchases-stock': 'purchases',
      'programs-list': 'programs',
      'programs-earnings': 'earnings',
      'programs-charges': 'programs',
      'financials-cashbox': 'payments',
      'financials-cashapp': 'payments',
      'financials-reimbursement': 'payments',
      'financials-losses': 'losses',
      'financials-books-check': 'payments',
      'menu': 'menu',
      'reports': 'reports',
      'archive': 'archive'
    };
    const key = subSection ? `${section}-${subSection}` : section;
    if (tabMap[key]) {
      setActiveTab(tabMap[key]);
    }
    if (section === 'reports') {
      fetchReportSummary();
    }
    if (section === 'inventory' && subSection === 'movements') {
      fetchInventoryTransactions();
    }
    if (section === 'programs' && subSection === 'charges') {
      fetchProgramCharges();
    }
    if (section === 'financials' && subSection === 'reimbursement') {
      fetchReimbursementData();
    }
  };

  // Sidebar section configuration
  const sidebarSections = [
    { id: 'dashboard', label: 'Dashboard', icon: '📊' },
    {
      id: 'sessions',
      label: 'Sessions',
      icon: '🎫',
      subItems: [
        { id: 'active', label: 'Active Sessions' },
        { id: 'history', label: 'Session History' }
      ]
    },
    {
      id: 'inventory',
      label: 'Inventory',
      icon: '📦',
      subItems: [
        { id: 'stock', label: 'Current Stock' },
        { id: 'lots', label: 'Lot Tracking' },
        { id: 'movements', label: 'Movements' },
        { id: 'count', label: 'Inventory Count' }
      ]
    },
    {
      id: 'purchases',
      label: 'Purchases',
      icon: '🧾',
      subItems: [
        { id: 'history', label: 'Purchase History' },
        { id: 'new', label: 'Enter Purchase' },
        { id: 'stock', label: 'Stock Update' }
      ]
    },
    {
      id: 'programs',
      label: 'Programs',
      icon: '🏷️',
      subItems: [
        { id: 'list', label: 'List & Balances' },
        { id: 'earnings', label: 'Earnings' },
        { id: 'charges', label: 'Charges' }
      ]
    },
    {
      id: 'financials',
      label: 'Financials',
      icon: '💰',
      subItems: [
        { id: 'cashapp', label: 'CashApp' },
        { id: 'reimbursement', label: 'Reimbursement' },
        { id: 'losses', label: 'Losses' },
        { id: 'books-check', label: 'Books Check' }
      ]
    },
    { id: 'menu', label: 'Menu', icon: '🍔' },
    { id: 'reports', label: 'Reports', icon: '📈' },
    { id: 'archive', label: 'Year Archive', icon: '🗄️' }
  ];

  // Check if a section is expanded
  const isSectionExpanded = (sectionId) => {
    return activeSection === sectionId;
  };

  return (
    <div>
      <Navbar />
      <div className="cashbox-layout">
        {/* Sidebar */}
        <div className={`cashbox-sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
          <div className="sidebar-header">
            <h2 style={{ color: 'var(--color-primary)', fontSize: '16px', margin: 0 }}>
              {!sidebarCollapsed && 'Concessions'}
            </h2>
            <button
              className="sidebar-toggle"
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              style={{ background: 'none', border: 'none', color: 'var(--color-text-subtle)', cursor: 'pointer', fontSize: '16px' }}
            >
              {sidebarCollapsed ? '→' : '←'}
            </button>
          </div>

          <nav className="sidebar-nav">
            {sidebarSections.map(section => (
              <div key={section.id} className="sidebar-section">
                <button
                  className={`sidebar-item ${activeSection === section.id ? 'active' : ''}`}
                  onClick={() => {
                    if (section.subItems) {
                      if (activeSection === section.id) {
                        // Already on this section, toggle or go to first sub
                        navigateTo(section.id, section.subItems[0].id);
                      } else {
                        navigateTo(section.id, section.subItems[0].id);
                      }
                    } else {
                      navigateTo(section.id);
                    }
                  }}
                >
                  <span className="sidebar-icon">{section.icon}</span>
                  {!sidebarCollapsed && <span className="sidebar-label">{section.label}</span>}
                </button>

                {/* Sub-items */}
                {!sidebarCollapsed && section.subItems && isSectionExpanded(section.id) && (
                  <div className="sidebar-subitems">
                    {section.subItems.map(sub => (
                      <button
                        key={sub.id}
                        className={`sidebar-subitem ${activeSubSection === sub.id ? 'active' : ''}`}
                        onClick={() => navigateTo(section.id, sub.id)}
                      >
                        {sub.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </nav>
        </div>

        {/* Main Content */}
        <div className="cashbox-main">
          {error && <div className="card"><div className="error-message">{error}</div></div>}
          {success && <div className="card"><div className="success-message">{success}</div></div>}

          {/* Dashboard Section */}
          {(activeSection === 'dashboard' || activeSection === 'purchases' || activeSection === 'menu') && (
            <ReceiptsNeededBanner
              refreshKey={`${activeSection}-${activeSubSection}-${menuItems.length}`}
              onEnterReceipt={activeSection === 'purchases' && activeSubSection === 'new' ? null : () => navigateTo('purchases', 'new')}
            />
          )}

          {activeSection === 'dashboard' && (
            <DashboardSection
              cashbox={cashbox}
              sessions={sessions}
              cashAppBalance={cashAppBalance}
              inventoryItems={inventoryItems}
              onNavigate={navigateTo}
              onOpenPOS={(sessionId) => navigate(`/cashbox/session/${sessionId}`)}
              onOpenVerification={() => setShowVerificationModal(true)}
            />
          )}

          {/* Financials - Cashbox SubSection */}
          {activeSection === 'financials' && activeSubSection === 'cashbox' && cashbox && (
            <CashboxSection
              cashbox={cashbox}
              editingCashbox={editingCashbox}
              setEditingCashbox={setEditingCashbox}
              editValues={{
                quarters: editQuarters,
                bills1: editBills1,
                bills5: editBills5,
                bills10: editBills10,
                bills20: editBills20,
                bills50: editBills50,
                bills100: editBills100
              }}
              setEditValues={(values) => {
                setEditQuarters(values.quarters);
                setEditBills1(values.bills1);
                setEditBills5(values.bills5);
                setEditBills10(values.bills10);
                setEditBills20(values.bills20);
                setEditBills50(values.bills50);
                setEditBills100(values.bills100);
              }}
              onUpdateCashbox={handleUpdateCashbox}
            />
          )}

          {/* Sessions - Active (Create + Active Sessions) */}
          {activeSection === 'sessions' && activeSubSection === 'active' && (
            <ActiveSessionsSection
              sessions={sessions}
              programs={programs}
              sessionName={sessionName}
              setSessionName={setSessionName}
              sessionProgramId={sessionProgramId}
              setSessionProgramId={setSessionProgramId}
              isTestSession={isTestSession}
              setIsTestSession={setIsTestSession}
              creatingSession={creatingSession}
              onCreateSession={handleCreateSession}
              onViewSession={(id) => navigate(`/concession-session/${id}`)}
              onCancelSession={handleCancelSession}
              getStatusBadgeClass={getStatusBadgeClass}
            />
          )}

          {/* Programs - List & Balances */}
          {activeSection === 'programs' && activeSubSection === 'list' && (
            <ProgramsListSection
              programs={programs}
              newProgramName={newProgramName}
              setNewProgramName={setNewProgramName}
              addingProgram={addingProgram}
              onAddProgram={handleAddProgram}
              editingProgramId={editingProgramId}
              editProgramName={editProgramName}
              setEditProgramName={setEditProgramName}
              onStartEditProgram={startEditingProgram}
              onUpdateProgram={handleUpdateProgram}
              onCancelEditProgram={cancelEditingProgram}
              onViewLog={openProgramLog}
              onOpenTransaction={openTransactionModal}
              onDeactivateProgram={handleDeactivateProgram}
            />
          )}

        {/* Transaction Modal */}
        {transactionProgramId && (
          <div className="pos-modal-overlay" onClick={closeTransactionModal}>
            <div className="pos-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '400px' }}>
              <h3 style={{ color: 'var(--color-primary)', marginBottom: '16px' }}>
                {programs.find(p => p.id === transactionProgramId)?.name} - Transaction
              </h3>

              <div className="form-group">
                <label>Transaction Type</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className={`btn ${transactionType === 'deposit' ? 'btn-primary' : ''}`}
                    onClick={() => setTransactionType('deposit')}
                    style={{ flex: 1 }}
                  >
                    Deposit
                  </button>
                  <button
                    type="button"
                    className={`btn ${transactionType === 'withdraw' ? 'btn-danger' : ''}`}
                    onClick={() => setTransactionType('withdraw')}
                    style={{ flex: 1 }}
                  >
                    Withdraw
                  </button>
                  <button
                    type="button"
                    className={`btn ${transactionType === 'record_existing' ? 'btn-primary' : ''}`}
                    onClick={() => setTransactionType('record_existing')}
                    style={{ flex: 1 }}
                    title="Explain money already in this program (e.g. an opening balance) without changing the balance"
                  >
                    Record existing
                  </button>
                </div>
                {transactionType === 'record_existing' && (
                  <div style={{ fontSize: '12px', color: 'var(--color-text-subtle)', marginTop: '6px' }}>
                    Explains money already in the balance (like an opening balance). The balance does not change.
                  </div>
                )}
              </div>

              <div className="form-group">
                <label>Amount</label>
                <input
                  type="number"
                  className="input"
                  step="0.01"
                  min="0.01"
                  value={transactionAmount}
                  onChange={(e) => setTransactionAmount(e.target.value)}
                  placeholder="0.00"
                  style={{ fontSize: '18px' }}
                />
              </div>

              <div className="form-group">
                <label>Description {transactionType === 'deposit' ? '(optional)' : '(required)'}</label>
                <input
                  type="text"
                  className="input"
                  value={transactionDescription}
                  onChange={(e) => setTransactionDescription(e.target.value)}
                  placeholder="e.g., Equipment purchase"
                />
              </div>

              <div style={{ display: 'flex', gap: '8px', marginTop: '16px' }}>
                <button
                  className="btn"
                  onClick={closeTransactionModal}
                  style={{ flex: 1 }}
                >
                  Cancel
                </button>
                <button
                  className={`btn ${transactionType === 'withdraw' ? 'btn-danger' : 'btn-primary'}`}
                  onClick={handleProgramTransaction}
                  style={{ flex: 1 }}
                >
                  {transactionType === 'deposit' ? 'Deposit' : transactionType === 'withdraw' ? 'Withdraw' : 'Record'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Program Log Modal */}
        {logProgramId && (
          <div className="pos-modal-overlay" onClick={closeProgramLog}>
            <div className="pos-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '500px', maxHeight: '80vh', overflow: 'auto' }}>
              <h3 style={{ color: 'var(--color-primary)', marginBottom: '16px' }}>
                {programs.find(p => p.id === logProgramId)?.name} - Transaction Log
              </h3>

              {loadingLog ? (
                <p style={{ color: 'var(--color-text-muted)', textAlign: 'center' }}>Loading...</p>
              ) : programLog.length === 0 ? (
                <p style={{ color: 'var(--color-text-subtle)', textAlign: 'center' }}>No transactions yet.</p>
              ) : (
                <div style={{ maxHeight: '400px', overflowY: 'auto' }}>
                  <table style={{ width: '100%' }}>
                    <thead>
                      <tr>
                        <th style={{ textAlign: 'left' }}>Date</th>
                        <th style={{ textAlign: 'left' }}>Source</th>
                        <th style={{ textAlign: 'right' }}>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {programLog.map((entry, index) => (
                        <tr key={index}>
                          <td style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
                            {formatDateTime(entry.created_at)}
                          </td>
                          <td style={{ fontSize: '13px', color: 'var(--color-text-subtle)' }}>
                            {entry.session_id === 0 ? 'Manual Adjustment' : entry.session_name || `Session #${entry.session_id}`}
                          </td>
                          <td style={{
                            textAlign: 'right',
                            fontWeight: 'bold',
                            color: entry.amount >= 0 ? 'var(--color-primary)' : 'var(--color-danger)'
                          }}>
                            {entry.amount >= 0 ? '+' : ''}{formatCurrency(entry.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <button
                className="btn"
                onClick={closeProgramLog}
                style={{ marginTop: '16px', width: '100%' }}
              >
                Close
              </button>
            </div>
          </div>
        )}

          {/* Programs - Earnings */}
          {activeSection === 'programs' && activeSubSection === 'earnings' && (
            <ProgramsEarningsSection programsWithEarnings={programsWithEarnings} />
          )}

          {/* Menu Section */}
          {activeSection === 'menu' && (
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
              <h2 style={{ fontSize: '18px', color: 'var(--color-primary)', margin: 0 }}>
                Manage Menu Items
              </h2>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <div style={{ display: 'flex', border: '1px solid var(--color-border)', borderRadius: '6px', overflow: 'hidden' }}>
                  <button
                    onClick={() => setMenuViewMode('grid')}
                    style={{
                      padding: '4px 10px', fontSize: '12px', border: 'none', cursor: 'pointer',
                      background: menuViewMode === 'grid' ? 'var(--color-primary)' : 'var(--color-bg-input)',
                      color: menuViewMode === 'grid' ? 'white' : 'var(--color-text-subtle)'
                    }}
                  >
                    Cards
                  </button>
                  <button
                    onClick={() => setMenuViewMode('list')}
                    style={{
                      padding: '4px 10px', fontSize: '12px', border: 'none', cursor: 'pointer',
                      borderLeft: '1px solid var(--color-border)',
                      background: menuViewMode === 'list' ? 'var(--color-primary)' : 'var(--color-bg-input)',
                      color: menuViewMode === 'list' ? 'white' : 'var(--color-text-subtle)'
                    }}
                  >
                    List
                  </button>
                </div>
                <button
                  className="btn btn-small"
                  onClick={handleDownloadMenuCSV}
                  style={{ background: 'var(--color-text-subtle)' }}
                >
                  Download CSV
                </button>
                <button
                  className="btn btn-small btn-primary"
                  onClick={handleSaveMenuToCSV}
                  disabled={savingCSV}
                >
                  {savingCSV ? 'Saving...' : 'Save to CSV'}
                </button>
              </div>
            </div>

            <form onSubmit={handleAddMenuItem} style={{ marginBottom: '24px' }}>
              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <div className="form-group" style={{ flex: '1', minWidth: '120px', marginBottom: 0 }}>
                  <label htmlFor="itemType">Item Type</label>
                  <select
                    id="itemType"
                    className="input"
                    value={newItemType}
                    onChange={(e) => setNewItemType(e.target.value)}
                  >
                    <option value="category">Category (group for POS)</option>
                    <option value="sellable">Sellable (1:1 inventory)</option>
                    <option value="composite">Composite (has ingredients)</option>
                    <option value="ingredient">Ingredient (used in composites)</option>
                    <option value="bulk_ingredient">Bulk Ingredient (containers)</option>
                  </select>
                </div>
                <div className="form-group" style={{ flex: '2', minWidth: '150px', marginBottom: 0 }}>
                  <label htmlFor="itemName">Item Name</label>
                  <input
                    type="text"
                    id="itemName"
                    className="input"
                    value={newItemName}
                    onChange={(e) => setNewItemName(e.target.value)}
                    placeholder={newItemType === 'bulk_ingredient' ? 'e.g., Nacho Chips' : 'e.g., Hot Dog'}
                    required
                  />
                </div>
                {/* Price field - only for sellable and composite */}
                {(newItemType === 'sellable' || newItemType === 'composite') && (
                  <div className="form-group" style={{ flex: '1', minWidth: '100px', marginBottom: 0 }}>
                    <label htmlFor="itemPrice">Price</label>
                    <input
                      type="number"
                      id="itemPrice"
                      className="input"
                      step="0.01"
                      min="0"
                      value={newItemPrice}
                      onChange={(e) => setNewItemPrice(e.target.value)}
                      placeholder="e.g., 3.00"
                    />
                  </div>
                )}
                {/* Unit cost for ingredients */}
                {(newItemType === 'ingredient') && (
                  <div className="form-group" style={{ flex: '1', minWidth: '100px', marginBottom: 0 }}>
                    <label htmlFor="itemUnitCost">Unit Cost</label>
                    <input
                      type="number"
                      id="itemUnitCost"
                      className="input"
                      step="0.01"
                      min="0"
                      value={newItemUnitCost}
                      onChange={(e) => setNewItemUnitCost(e.target.value)}
                      placeholder="e.g., 0.25"
                    />
                  </div>
                )}
                {/* Bulk ingredient fields */}
                {newItemType === 'bulk_ingredient' && (
                  <>
                    <div className="form-group" style={{ flex: '1', minWidth: '100px', marginBottom: 0 }}>
                      <label htmlFor="containerName">Container</label>
                      <input
                        type="text"
                        id="containerName"
                        className="input"
                        value={newItemContainerName}
                        onChange={(e) => setNewItemContainerName(e.target.value)}
                        placeholder="bag, can, jar"
                      />
                    </div>
                    <div className="form-group" style={{ flex: '1', minWidth: '80px', marginBottom: 0 }}>
                      <label htmlFor="servingsPerContainer">Servings</label>
                      <input
                        type="number"
                        id="servingsPerContainer"
                        className="input"
                        min="1"
                        value={newItemServingsPerContainer}
                        onChange={(e) => setNewItemServingsPerContainer(e.target.value)}
                        placeholder="15"
                      />
                    </div>
                    <div className="form-group" style={{ flex: '1', minWidth: '100px', marginBottom: 0 }}>
                      <label htmlFor="costPerContainer">Cost/Container</label>
                      <input
                        type="number"
                        id="costPerContainer"
                        className="input"
                        step="0.01"
                        min="0"
                        value={newItemCostPerContainer}
                        onChange={(e) => setNewItemCostPerContainer(e.target.value)}
                        placeholder="4.50"
                      />
                    </div>
                  </>
                )}
                {/* Parent category - only for sellable */}
                {newItemType === 'sellable' && (
                  <div className="form-group" style={{ flex: '1', minWidth: '120px', marginBottom: 0 }}>
                    <label htmlFor="itemParent">Parent</label>
                    <select
                      id="itemParent"
                      className="input"
                      value={newItemParentId}
                      onChange={(e) => setNewItemParentId(e.target.value)}
                    >
                      <option value="">None</option>
                      {parentItems.map((item) => (
                        <option key={item.id} value={item.id}>{item.name}</option>
                      ))}
                    </select>
                  </div>
                )}
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={addingMenuItem}
                  style={{ whiteSpace: 'nowrap' }}
                >
                  {addingMenuItem ? 'Adding...' : 'Add Item'}
                </button>
              </div>
              {/* Type helper text */}
              <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--color-text-muted)' }}>
                {newItemType === 'category' && 'A group to organize items in the POS grid (e.g., Drinks, Snacks)'}
                {newItemType === 'sellable' && 'Items sold directly with 1:1 inventory tracking (e.g., Gatorade, Candy)'}
                {newItemType === 'composite' && 'Items made from ingredients - inventory deducted from components (e.g., Hot Dog, Nachos)'}
                {newItemType === 'ingredient' && 'Precise items used in composites, not sold directly (e.g., Buns, Wieners)'}
                {newItemType === 'bulk_ingredient' && 'Container-based items reconciled at session close (e.g., Nacho Chips, Condiments)'}
              </div>
            </form>

            {/* Menu Organization Tabs */}
            <div className="menu-tabs">
              <button
                className={`menu-tab-button ${activeMenuTab === 'all' ? 'active' : ''}`}
                onClick={() => setActiveMenuTab('all')}
              >
                All Items
                <span className="menu-tab-badge">{getMenuCategoryCounts.all}</span>
              </button>
              <button
                className={`menu-tab-button ${activeMenuTab === 'sellable' ? 'active' : ''}`}
                onClick={() => setActiveMenuTab('sellable')}
              >
                Sellable
                <span className="menu-tab-badge">{getMenuCategoryCounts.sellable}</span>
              </button>
              <button
                className={`menu-tab-button ${activeMenuTab === 'composite' ? 'active' : ''}`}
                onClick={() => setActiveMenuTab('composite')}
              >
                Composite
                <span className="menu-tab-badge">{getMenuCategoryCounts.composite}</span>
              </button>
              <button
                className={`menu-tab-button ${activeMenuTab === 'ingredients' ? 'active' : ''}`}
                onClick={() => setActiveMenuTab('ingredients')}
              >
                Ingredients
                <span className="menu-tab-badge">{getMenuCategoryCounts.ingredients}</span>
              </button>
              <button
                className={`menu-tab-button ${activeMenuTab === 'bulk' ? 'active' : ''}`}
                onClick={() => setActiveMenuTab('bulk')}
              >
                Bulk
                <span className="menu-tab-badge">{getMenuCategoryCounts.bulk}</span>
              </button>
            </div>

            {/* Menu Items Display */}
            {menuItems.length === 0 ? (
              <div className="menu-empty-state">
                <div className="menu-empty-icon">📦</div>
                <div className="menu-empty-text">No menu items yet</div>
                <div className="menu-empty-subtext">Add your first item using the form above</div>
              </div>
            ) : getFilteredMenuItems.length === 0 ? (
              <div className="menu-empty-state">
                <div className="menu-empty-icon">🔍</div>
                <div className="menu-empty-text">No items in this category</div>
                <div className="menu-empty-subtext">Try switching to a different tab</div>
              </div>
            ) : menuViewMode === 'list' ? (
              /* Compact List View - grouped by category */
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {(() => {
                  // Separate categories (parent items with no price) from standalone items
                  const isCategory = (item) => item.price === null && item.parent_id === null && (!item.item_type || item.item_type === 'sellable') && !['ingredient', 'bulk_ingredient', 'composite'].includes(item.item_type);
                  const categories = menuItems.filter(item => isCategory(item) && item.subItems && item.subItems.length > 0);
                  const standalone = getFilteredMenuItems.filter(item => item.parent_id === null && (item.price !== null || ['ingredient', 'bulk_ingredient', 'composite'].includes(item.item_type)));
                  const emptyCategories = menuItems.filter(item => isCategory(item) && (!item.subItems || item.subItems.length === 0));

                  const renderItemRow = (item, indent = false) => {
                    const isEditingThis = editingMenuItemId === item.id;
                    return (
                      <React.Fragment key={item.id}>
                        <tr style={{ borderBottom: isEditingThis ? 'none' : '1px solid var(--color-border)' }}>
                          <td style={{ padding: '6px 12px', paddingLeft: indent ? '28px' : '12px' }}>
                            <span style={{ fontWeight: '500', color: 'var(--color-text)' }}>{item.name}</span>
                            {item.receiptNeeded > 0 && (
                              <span
                                title={`${item.receiptNeeded} sold that no receipt accounts for. Enter the receipt to clear this.`}
                                style={{ marginLeft: '8px', fontSize: '10px', padding: '2px 6px', borderRadius: '4px', fontWeight: '600', background: 'rgba(234, 179, 8, 0.18)', color: 'var(--color-warning)' }}
                              >
                                Receipt needed · {item.receiptNeeded}
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '6px 12px' }}>
                            <span style={{
                              fontSize: '10px', padding: '2px 6px', borderRadius: '4px', fontWeight: '600',
                              background: item.item_type === 'sellable' ? '#dcfce7' : item.item_type === 'composite' ? '#ede9fe' : item.item_type === 'ingredient' ? '#fef3c7' : '#dbeafe',
                              color: item.item_type === 'sellable' ? '#22c55e' : item.item_type === 'composite' ? '#8b5cf6' : item.item_type === 'ingredient' ? '#f59e0b' : '#3b82f6'
                            }}>
                              {item.item_type === 'bulk_ingredient' ? 'Bulk' : (item.item_type || 'sellable')}
                            </span>
                          </td>
                          <td style={{ padding: '6px 12px', textAlign: 'right' }}>
                            <span
                              onClick={() => !isEditingThis && startEditingMenuItem(item)}
                              style={{ cursor: isEditingThis ? 'default' : 'pointer', color: 'var(--color-primary)', fontWeight: '600' }}
                              title={isEditingThis ? '' : 'Click to edit'}
                            >
                              {item.price != null ? formatCurrency(item.price) : '-'}
                            </span>
                          </td>
                          <td
                            style={{ padding: '6px 12px', textAlign: 'right', color: 'var(--color-text-muted)' }}
                            title={item.lastReceiptDate ? `From the receipt of ${item.lastReceiptDate}` : 'No receipt yet'}
                          >
                            {item.lastUnitCost > 0 ? formatCurrency(item.lastUnitCost) : '-'}
                          </td>
                          <td style={{ padding: '6px 12px', textAlign: 'center' }}>
                            {item.track_inventory ? (
                              <span style={{
                                color: item.quantity_on_hand === 0 ? '#ef4444' : item.quantity_on_hand <= 20 ? '#f59e0b' : '#22c55e',
                                fontWeight: '500'
                              }}>
                                {item.quantity_on_hand ?? '-'}
                              </span>
                            ) : (
                              <span style={{ color: 'var(--color-text-muted)' }}>-</span>
                            )}
                          </td>
                          <td style={{ padding: '6px 12px', textAlign: 'center' }}>
                            {isEditingThis ? (
                              <button className="btn btn-small" onClick={cancelEditingMenuItem} style={{ fontSize: '11px', padding: '2px 8px' }}>Cancel</button>
                            ) : (
                              <button className="btn btn-small" onClick={() => startEditingMenuItem(item)} style={{ fontSize: '11px', padding: '2px 8px', background: 'var(--color-primary)', color: 'white' }}>Edit</button>
                            )}
                          </td>
                        </tr>
                        {isEditingThis && (
                          <tr style={{ borderBottom: '2px solid var(--color-primary)' }}>
                            <td colSpan="6" style={{ padding: '8px 12px', background: 'var(--color-bg-input)' }}>
                              <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                                <div style={{ flex: '2', minWidth: '120px' }}>
                                  <label style={{ display: 'block', fontSize: '11px', fontWeight: '600', color: 'var(--color-text-subtle)', marginBottom: '3px' }}>Name</label>
                                  <input className="input" value={editMenuItemName} onChange={(e) => setEditMenuItemName(e.target.value)} style={{ fontSize: '13px', padding: '6px 8px', width: '100%', boxSizing: 'border-box' }} />
                                </div>
                                <div style={{ flex: '1', minWidth: '100px' }}>
                                  <label style={{ display: 'block', fontSize: '11px', fontWeight: '600', color: 'var(--color-text-subtle)', marginBottom: '3px' }}>Type</label>
                                  <select className="input" value={editMenuItemType} onChange={(e) => setEditMenuItemType(e.target.value)} style={{ fontSize: '12px', padding: '6px 8px', width: '100%', boxSizing: 'border-box' }}>
                                    <option value="sellable">Sellable</option>
                                    <option value="composite">Composite</option>
                                    <option value="ingredient">Ingredient</option>
                                    <option value="bulk_ingredient">Bulk Ingredient</option>
                                  </select>
                                </div>
                                <div style={{ flex: '1', minWidth: '110px' }}>
                                  <label style={{ display: 'block', fontSize: '11px', fontWeight: '600', color: 'var(--color-text-subtle)', marginBottom: '3px' }}>Category</label>
                                  <select className="input" value={editMenuItemParentId} onChange={async (e) => {
                                    if (e.target.value === '__new__') {
                                      const name = window.prompt('New category name:');
                                      if (name && name.trim()) {
                                        try {
                                          const res = await fetch('/api/menu', {
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify({ name: name.trim(), price: null, itemType: 'sellable' })
                                          });
                                          const data = await res.json();
                                          if (res.ok && data.id) {
                                            await fetchData();
                                            setEditMenuItemParentId(String(data.id));
                                          }
                                        } catch { /* ignore */ }
                                      }
                                    } else {
                                      setEditMenuItemParentId(e.target.value);
                                    }
                                  }} style={{ fontSize: '12px', padding: '6px 8px', width: '100%', boxSizing: 'border-box' }}>
                                    <option value="">None</option>
                                    {parentItems.filter(p => p.id !== item.id).map(p => (
                                      <option key={p.id} value={p.id}>{p.name}</option>
                                    ))}
                                    <option value="__new__">+ New Category</option>
                                  </select>
                                </div>
                                <div style={{ flex: '1', minWidth: '100px' }}>
                                  <label style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: 'var(--color-primary)', marginBottom: '3px' }}>Sell Price</label>
                                  <div style={{ position: 'relative' }}>
                                    <span style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-primary)', fontWeight: '600' }}>$</span>
                                    <input className="input" type="number" step="0.01" value={editMenuItemPrice} onChange={(e) => setEditMenuItemPrice(e.target.value)} style={{ fontSize: '14px', fontWeight: '600', padding: '6px 8px 6px 20px', width: '100%', boxSizing: 'border-box', border: '2px solid var(--color-primary)', borderRadius: '6px' }} />
                                  </div>
                                </div>
                                <div style={{ flex: '1', minWidth: '90px' }}>
                                  <label style={{ display: 'block', fontSize: '11px', color: 'var(--color-text-muted)', marginBottom: '3px' }}>Unit Cost</label>
                                  <input className="input" type="number" step="0.01" value={editMenuItemUnitCost} onChange={(e) => setEditMenuItemUnitCost(e.target.value)} placeholder="auto from receipts" style={{ fontSize: '12px', padding: '6px 8px', width: '100%', boxSizing: 'border-box', color: 'var(--color-text-muted)' }} />
                                </div>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--color-text-subtle)', whiteSpace: 'nowrap' }}>
                                  <input type="checkbox" checked={editMenuItemTrackInventory} onChange={(e) => setEditMenuItemTrackInventory(e.target.checked)} />
                                  Track Inv.
                                </label>
                                <button className="btn btn-small btn-primary" onClick={() => handleUpdateMenuItem(item.id)} style={{ fontSize: '12px', padding: '6px 14px', whiteSpace: 'nowrap' }}>Save</button>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  };

                  const typePriority = { composite: 0, sellable: 1, ingredient: 2, bulk_ingredient: 3 };
                  const sortByType = (a, b) => (typePriority[a.item_type] ?? 1) - (typePriority[b.item_type] ?? 1);
                  standalone.sort(sortByType);

                  const tableHeader = (
                    <thead>
                      <tr style={{ background: 'var(--color-bg-input)', borderBottom: '2px solid var(--color-border)' }}>
                        <th style={{ textAlign: 'left', padding: '8px 12px', color: 'var(--color-text-subtle)', fontWeight: '600' }}>Item</th>
                        <th style={{ textAlign: 'left', padding: '8px 12px', color: 'var(--color-text-subtle)', fontWeight: '600', width: '80px' }}>Type</th>
                        <th style={{ textAlign: 'right', padding: '8px 12px', color: 'var(--color-primary)', fontWeight: '600', width: '120px' }}>Sell Price</th>
                        <th style={{ textAlign: 'right', padding: '8px 12px', color: 'var(--color-text-muted)', fontWeight: '600', width: '120px' }}>Last Unit Cost</th>
                        <th style={{ textAlign: 'center', padding: '8px 12px', color: 'var(--color-text-subtle)', fontWeight: '600', width: '60px' }}>Stock</th>
                        <th style={{ textAlign: 'center', padding: '8px 12px', width: '80px' }}></th>
                      </tr>
                    </thead>
                  );

                  return (
                    <>
                      {/* Category groups (shown first) */}
                      {categories.map(cat => {
                        const isCollapsed = collapsedMenuCategories.has(cat.id);
                        const filteredSubs = (cat.subItems || []).filter(sub => {
                          if (activeMenuTab === 'all') return true;
                          const t = sub.item_type || 'sellable';
                          if (activeMenuTab === 'sellable') return t === 'sellable';
                          if (activeMenuTab === 'composite') return t === 'composite';
                          if (activeMenuTab === 'ingredients') return t === 'ingredient';
                          if (activeMenuTab === 'bulk') return t === 'bulk_ingredient';
                          return true;
                        });
                        if (filteredSubs.length === 0 && activeMenuTab !== 'all') return null;
                        return (
                          <div key={cat.id} style={{ border: '1px solid var(--color-border)', borderRadius: '8px', overflow: 'hidden' }}>
                            <div
                              onClick={() => setCollapsedMenuCategories(prev => {
                                const next = new Set(prev);
                                if (next.has(cat.id)) next.delete(cat.id);
                                else next.add(cat.id);
                                return next;
                              })}
                              style={{
                                padding: '10px 12px',
                                background: 'var(--color-primary)',
                                color: 'white',
                                cursor: 'pointer',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                userSelect: 'none'
                              }}
                            >
                              <span style={{ fontWeight: '600', fontSize: '14px' }}>
                                {isCollapsed ? '>' : 'v'} {cat.name}
                              </span>
                              <span style={{ fontSize: '12px', opacity: 0.8 }}>
                                {filteredSubs.length} item{filteredSubs.length !== 1 ? 's' : ''}
                              </span>
                            </div>
                            {!isCollapsed && (
                              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                                {tableHeader}
                                <tbody>{[...filteredSubs].sort(sortByType).map(sub => renderItemRow(sub, true))}</tbody>
                              </table>
                            )}
                          </div>
                        );
                      })}

                      {/* Uncategorized items */}
                      {standalone.length > 0 && (
                        <div style={{ border: '1px solid var(--color-border)', borderRadius: '8px', overflow: 'hidden' }}>
                          <div style={{ padding: '8px 12px', background: 'var(--color-bg-input)', borderBottom: '1px solid var(--color-border)', fontSize: '13px', fontWeight: '600', color: 'var(--color-text-subtle)' }}>
                            Uncategorized Items
                          </div>
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                            {tableHeader}
                            <tbody>{standalone.map(item => renderItemRow(item))}</tbody>
                          </table>
                        </div>
                      )}

                      {/* Empty categories */}
                      {emptyCategories.length > 0 && activeMenuTab === 'all' && (
                        <div style={{ border: '1px solid var(--color-border)', borderRadius: '8px', overflow: 'hidden' }}>
                          <div style={{ padding: '8px 12px', background: 'var(--color-bg-input)', borderBottom: '1px solid var(--color-border)', fontSize: '13px', fontWeight: '600', color: 'var(--color-text-muted)' }}>
                            Empty Categories
                          </div>
                          {emptyCategories.map(cat => (
                            <div key={cat.id} style={{ padding: '6px 12px', borderBottom: '1px solid var(--color-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span style={{ color: 'var(--color-text-muted)', fontSize: '13px' }}>{cat.name}</span>
                              <button className="btn btn-small" onClick={() => handleDeleteMenuItem(cat.id, cat.name)} style={{ fontSize: '11px', padding: '2px 8px', background: '#ef4444', color: 'white' }}>Remove</button>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()
                }
              </div>
            ) : (
              /* Card Grid View */
              <div className="menu-items-grid">
                {getFilteredMenuItems.map((item) => (
                  <MenuItemCard
                    key={item.id}
                    item={item}
                    category={item.category}
                    components={item.components}
                    onEdit={() => startEditingMenuItem(item)}
                    onDelete={() => handleDeleteMenuItem(item.id, item.name)}
                    isEditing={editingMenuItemId === item.id}
                    editState={editingMenuItemId === item.id ? {
                      name: editMenuItemName,
                      price: editMenuItemPrice,
                      unitCost: editMenuItemUnitCost,
                      trackInventory: editMenuItemTrackInventory,
                      itemType: editMenuItemType,
                      defaultCogs: defaultCogsMap[item.id] != null ? String(defaultCogsMap[item.id]) : null,
                    } : null}
                    onEditChange={(state) => {
                      setEditMenuItemName(state.name);
                      setEditMenuItemPrice(state.price);
                      setEditMenuItemUnitCost(state.unitCost);
                      setEditMenuItemTrackInventory(state.trackInventory);
                      if (state.itemType !== undefined) setEditMenuItemType(state.itemType);
                    }}
                    onEditSave={() => handleUpdateMenuItem(item.id)}
                    onEditCancel={cancelEditingMenuItem}
                  />
                ))}
              </div>
            )}

            {/* Legacy Drag-and-Drop View - Hidden, keeping for potential future use */}
            {false && menuItems.length > 0 && (
              <div>
                <p style={{ color: 'var(--color-text-subtle)', fontSize: '12px', marginBottom: '12px' }}>
                  Drag items to reorder. Drag an item onto a category (no price) to make it a sub-item.
                </p>
                {menuItems.map((item, index) => (
                  <div key={item.id} style={{ position: 'relative', marginBottom: '8px' }}>
                    {/* Drop indicator before item */}
                    {dropIndicator?.itemId === item.id && dropIndicator?.position === 'before' && dropIndicator?.parentId === null && (
                      <div style={{
                        height: '4px',
                        background: 'var(--color-primary)',
                        borderRadius: '2px',
                        marginBottom: '4px',
                        boxShadow: '0 0 8px rgba(34, 197, 94, 0.5)'
                      }} />
                    )}
                    <div
                      draggable={editingMenuItemId !== item.id}
                      onDragStart={(e) => handleDragStart(e, item, null)}
                      onDragOver={(e) => handleDragOver(e, item, null)}
                      onDragLeave={handleDragLeave}
                      onDrop={(e) => handleDrop(e, item, null)}
                      onDragEnd={handleDragEnd}
                      style={{
                        background: dropIndicator?.itemId === item.id && dropIndicator?.position === 'into' ? 'rgba(34, 197, 94, 0.15)' : 'var(--color-bg-input)',
                        padding: '12px',
                        borderRadius: '8px',
                        cursor: editingMenuItemId === item.id ? 'default' : 'grab',
                        opacity: draggedItem?.id === item.id ? 0.5 : 1,
                        border: dropIndicator?.itemId === item.id && dropIndicator?.position === 'into' ? '2px dashed var(--color-primary)' : '2px solid transparent',
                        transition: 'background 0.15s ease, border 0.15s ease'
                      }}
                    >
                    {editingMenuItemId === item.id ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                          <input
                            type="text"
                            className="input"
                            value={editMenuItemName}
                            onChange={(e) => setEditMenuItemName(e.target.value)}
                            placeholder="Item name"
                            style={{ flex: 2, minWidth: '120px' }}
                          />
                          {item.price !== null && (
                            <input
                              type="number"
                              className="input"
                              step="0.01"
                              min="0"
                              value={editMenuItemPrice}
                              onChange={(e) => setEditMenuItemPrice(e.target.value)}
                              placeholder="Price"
                              style={{ flex: 1, minWidth: '80px' }}
                            />
                          )}
                        </div>
                        {item.price !== null && (
                          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                            <label style={{ color: 'var(--color-text-subtle)', fontSize: '12px' }}>Unit Cost:</label>
                            <input
                              type="number"
                              className="input"
                              step="0.01"
                              min="0"
                              value={editMenuItemUnitCost}
                              onChange={(e) => setEditMenuItemUnitCost(e.target.value)}
                              placeholder="0.00"
                              style={{ width: '80px' }}
                            />
                            <label style={{ color: 'var(--color-text-subtle)', fontSize: '12px', marginLeft: '8px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <input
                                type="checkbox"
                                checked={editMenuItemTrackInventory}
                                onChange={(e) => setEditMenuItemTrackInventory(e.target.checked)}
                              />
                              Track Inventory
                            </label>
                          </div>
                        )}
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button
                            className="btn btn-primary btn-small"
                            onClick={() => handleUpdateMenuItem(item.id)}
                          >
                            Save
                          </button>
                          <button
                            className="btn btn-small"
                            onClick={cancelEditingMenuItem}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ color: 'var(--color-text-subtle)', cursor: 'grab' }}>☰</span>
                          <strong style={{ color: item.active ? 'var(--color-primary)' : 'var(--color-text-muted)' }}>
                            {item.name}
                          </strong>
                          {item.price !== null && (
                            <>
                              <span style={{ color: 'var(--color-text-muted)', marginLeft: '12px' }}>
                                {formatCurrency(item.price)}
                              </span>
                              {item.lastUnitCost > 0 && (
                                <span style={{ color: 'var(--color-text-muted)', marginLeft: '6px', fontSize: '11px' }} title={item.lastReceiptDate ? `From the receipt of ${item.lastReceiptDate}` : ''}>
                                  (last cost: {formatCurrency(item.lastUnitCost)})
                                </span>
                              )}
                              {item.receiptNeeded > 0 && (
                                <span style={{ marginLeft: '6px', fontSize: '10px', padding: '2px 6px', borderRadius: '4px', fontWeight: '600', background: 'rgba(234, 179, 8, 0.18)', color: 'var(--color-warning)' }}>
                                  Receipt needed · {item.receiptNeeded}
                                </span>
                              )}
                              {item.is_composite === 1 && (
                                <span style={{
                                  color: 'var(--color-warning)',
                                  marginLeft: '8px',
                                  fontSize: '11px',
                                  background: 'rgba(245, 158, 11, 0.15)',
                                  padding: '2px 6px',
                                  borderRadius: '4px'
                                }}>
                                  Composite ({item.components?.length || 0})
                                </span>
                              )}
                              {item.track_inventory === 0 && (
                                <span style={{
                                  color: 'var(--color-text-muted)',
                                  marginLeft: '8px',
                                  fontSize: '10px',
                                  fontStyle: 'italic'
                                }}>
                                  (no tracking)
                                </span>
                              )}
                              {item.track_inventory !== 0 && item.quantity_on_hand !== undefined && item.quantity_on_hand !== null && (
                                <span style={{
                                  color: item.quantity_on_hand <= 5 ? 'var(--color-danger)' : 'var(--color-text-muted)',
                                  marginLeft: '8px',
                                  fontSize: '11px'
                                }}>
                                  Stock: {item.quantity_on_hand}
                                </span>
                              )}
                            </>
                          )}
                          {item.price === null && (
                            <>
                              <span style={{ color: 'var(--color-text-subtle)', marginLeft: '12px', fontSize: '12px' }}>
                                (Category - {item.subItems?.length || 0} items)
                              </span>
                              {item.subItems && item.subItems.length > 0 && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); toggleCategoryCollapse(item.id); }}
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: 'var(--color-text-muted)',
                                    cursor: 'pointer',
                                    marginLeft: '8px',
                                    fontSize: '14px',
                                    padding: '2px 6px'
                                  }}
                                  title={collapsedCategories.has(item.id) ? 'Expand' : 'Collapse'}
                                >
                                  {collapsedCategories.has(item.id) ? '▶' : '▼'}
                                </button>
                              )}
                            </>
                          )}
                          {!item.active && (
                            <span style={{ color: 'var(--color-text-muted)', marginLeft: '12px', fontSize: '12px' }}>
                              (Inactive)
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            className="btn btn-small"
                            onClick={() => startEditingMenuItem(item)}
                          >
                            Edit
                          </button>
                          {item.price !== null && (
                            <button
                              className="btn btn-small"
                              onClick={() => openCompositeEditor(item)}
                              style={{ background: item.is_composite ? 'var(--color-warning)' : 'var(--color-text-muted)' }}
                              title={item.is_composite ? 'Edit composite components' : 'Make this a composite item'}
                            >
                              Components
                            </button>
                          )}
                          {item.active ? (
                            <>
                              <button
                                className="btn btn-small"
                                onClick={() => handleDeactivateMenuItem(item.id, item.name)}
                                style={{ background: 'var(--color-text-muted)' }}
                              >
                                Deactivate
                              </button>
                              <button
                                className="btn btn-danger btn-small"
                                onClick={() => handleDeleteMenuItem(item.id, item.name)}
                              >
                                Delete
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                className="btn btn-small"
                                onClick={() => handleReactivateMenuItem(item.id, item.name)}
                                style={{ background: 'var(--color-primary)' }}
                              >
                                Reactivate
                              </button>
                              <button
                                className="btn btn-danger btn-small"
                                onClick={() => handleDeleteMenuItem(item.id, item.name)}
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                    {item.subItems && item.subItems.length > 0 && !collapsedCategories.has(item.id) && (
                      <div style={{ marginTop: '8px', paddingLeft: '20px' }}>
                        {item.subItems.map((sub, subIndex) => (
                          <div key={sub.id} style={{ position: 'relative' }}>
                            {/* Drop indicator before sub-item */}
                            {dropIndicator?.itemId === sub.id && dropIndicator?.position === 'before' && dropIndicator?.parentId === item.id && (
                              <div style={{
                                height: '3px',
                                background: 'var(--color-primary)',
                                borderRadius: '2px',
                                marginBottom: '2px',
                                boxShadow: '0 0 6px rgba(34, 197, 94, 0.5)'
                              }} />
                            )}
                            <div
                              draggable={editingMenuItemId !== sub.id}
                              onDragStart={(e) => handleDragStart(e, sub, item.id)}
                              onDragOver={(e) => handleDragOver(e, sub, item.id)}
                              onDragLeave={handleDragLeave}
                              onDrop={(e) => handleDrop(e, sub, item.id)}
                              onDragEnd={handleDragEnd}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                padding: '6px 8px',
                                borderBottom: '1px solid var(--color-border)',
                                flexWrap: 'wrap',
                                gap: '6px',
                                cursor: editingMenuItemId === sub.id ? 'default' : 'grab',
                                opacity: draggedItem?.id === sub.id ? 0.5 : 1,
                                background: 'transparent',
                                borderRadius: '4px',
                                transition: 'background 0.15s ease'
                              }}
                            >
                            {editingMenuItemId === sub.id ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', width: '100%' }}>
                                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                                  <input
                                    type="text"
                                    className="input"
                                    value={editMenuItemName}
                                    onChange={(e) => setEditMenuItemName(e.target.value)}
                                    placeholder="Item name"
                                    style={{ flex: 2, minWidth: '100px', padding: '6px' }}
                                  />
                                  <input
                                    type="number"
                                    className="input"
                                    step="0.01"
                                    min="0"
                                    value={editMenuItemPrice}
                                    onChange={(e) => setEditMenuItemPrice(e.target.value)}
                                    placeholder="Price"
                                    style={{ flex: 1, minWidth: '70px', padding: '6px' }}
                                  />
                                </div>
                                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                                  <label style={{ color: 'var(--color-text-subtle)', fontSize: '11px' }}>Cost:</label>
                                  <input
                                    type="number"
                                    className="input"
                                    step="0.01"
                                    min="0"
                                    value={editMenuItemUnitCost}
                                    onChange={(e) => setEditMenuItemUnitCost(e.target.value)}
                                    placeholder="0.00"
                                    style={{ width: '70px', padding: '4px' }}
                                  />
                                  <label style={{ color: 'var(--color-text-subtle)', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                    <input
                                      type="checkbox"
                                      checked={editMenuItemTrackInventory}
                                      onChange={(e) => setEditMenuItemTrackInventory(e.target.checked)}
                                    />
                                    Track
                                  </label>
                                  <button
                                    className="btn btn-primary btn-small"
                                    onClick={() => handleUpdateMenuItem(sub.id)}
                                    style={{ padding: '4px 8px', fontSize: '12px' }}
                                  >
                                    Save
                                  </button>
                                  <button
                                    className="btn btn-small"
                                    onClick={cancelEditingMenuItem}
                                    style={{ padding: '4px 8px', fontSize: '12px' }}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <span style={{ color: sub.active ? 'var(--color-text-muted)' : 'var(--color-text-muted)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                  <span style={{ color: 'var(--color-text-subtle)', cursor: 'grab', fontSize: '12px' }}>☰</span>
                                  {sub.name} - {formatCurrency(sub.price)}
                                  {sub.unit_cost > 0 && (
                                    <span style={{ color: 'var(--color-text-muted)', fontSize: '10px' }}>
                                      (cost: {formatCurrency(sub.unit_cost)})
                                    </span>
                                  )}
                                  {sub.is_composite === 1 && (
                                    <span style={{
                                      color: 'var(--color-warning)',
                                      fontSize: '10px',
                                      background: 'rgba(245, 158, 11, 0.15)',
                                      padding: '1px 4px',
                                      borderRadius: '3px'
                                    }}>
                                      Composite ({sub.components?.length || 0})
                                    </span>
                                  )}
                                  {sub.track_inventory === 0 && (
                                    <span style={{ color: 'var(--color-text-muted)', fontSize: '9px', fontStyle: 'italic' }}>
                                      (no track)
                                    </span>
                                  )}
                                  {sub.track_inventory !== 0 && sub.quantity_on_hand !== undefined && sub.quantity_on_hand !== null && (
                                    <span style={{
                                      color: sub.quantity_on_hand <= 5 ? 'var(--color-danger)' : 'var(--color-text-muted)',
                                      fontSize: '10px'
                                    }}>
                                      Stock: {sub.quantity_on_hand}
                                    </span>
                                  )}
                                  {!sub.active && <span style={{ color: 'var(--color-text-muted)', marginLeft: '8px' }}>(Inactive)</span>}
                                </span>
                                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                  <button
                                    className="btn btn-small"
                                    onClick={() => startEditingMenuItem(sub)}
                                    style={{ padding: '4px 8px', fontSize: '12px' }}
                                  >
                                    Edit
                                  </button>
                                  <button
                                    className="btn btn-small"
                                    onClick={() => openCompositeEditor(sub)}
                                    style={{
                                      padding: '4px 8px',
                                      fontSize: '12px',
                                      background: sub.is_composite ? 'var(--color-warning)' : 'var(--color-text-muted)'
                                    }}
                                    title={sub.is_composite ? 'Edit components' : 'Make composite'}
                                  >
                                    Components
                                  </button>
                                  {sub.active ? (
                                    <>
                                      <button
                                        className="btn btn-small"
                                        onClick={() => handleDeactivateMenuItem(sub.id, sub.name)}
                                        style={{ padding: '4px 8px', fontSize: '12px', background: 'var(--color-text-muted)' }}
                                      >
                                        Deactivate
                                      </button>
                                      <button
                                        className="btn btn-danger btn-small"
                                        onClick={() => handleDeleteMenuItem(sub.id, sub.name)}
                                        style={{ padding: '4px 8px', fontSize: '12px' }}
                                      >
                                        Delete
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      <button
                                        className="btn btn-small"
                                        onClick={() => handleReactivateMenuItem(sub.id, sub.name)}
                                        style={{ padding: '4px 8px', fontSize: '12px', background: 'var(--color-primary)' }}
                                      >
                                        Reactivate
                                      </button>
                                      <button
                                        className="btn btn-danger btn-small"
                                        onClick={() => handleDeleteMenuItem(sub.id, sub.name)}
                                        style={{ padding: '4px 8px', fontSize: '12px' }}
                                      >
                                        Delete
                                      </button>
                                    </>
                                  )}
                                </div>
                              </>
                            )}
                            </div>
                            {/* Drop indicator after sub-item */}
                            {dropIndicator?.itemId === sub.id && dropIndicator?.position === 'after' && dropIndicator?.parentId === item.id && (
                              <div style={{
                                height: '3px',
                                background: 'var(--color-primary)',
                                borderRadius: '2px',
                                marginTop: '2px',
                                boxShadow: '0 0 6px rgba(34, 197, 94, 0.5)'
                              }} />
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    </div>
                    {/* Drop indicator after top-level item */}
                    {dropIndicator?.itemId === item.id && dropIndicator?.position === 'after' && dropIndicator?.parentId === null && (
                      <div style={{
                        height: '4px',
                        background: 'var(--color-primary)',
                        borderRadius: '2px',
                        marginTop: '4px',
                        marginBottom: '4px',
                        boxShadow: '0 0 8px rgba(34, 197, 94, 0.5)'
                      }} />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Composite Item Editor Modal */}
        {editingCompositeItem && (
          <div className="modal-overlay" onClick={closeCompositeEditor}>
            <div
              className="modal-content"
              onClick={(e) => e.stopPropagation()}
              style={{ maxWidth: '600px', maxHeight: '80vh', overflowY: 'auto' }}
            >
              <h2 style={{ marginBottom: '16px', color: 'var(--color-primary)' }}>
                Edit Components: {editingCompositeItem.name}
              </h2>

              {loadingComponents ? (
                <p style={{ textAlign: 'center', color: 'var(--color-text-subtle)' }}>Loading components...</p>
              ) : (
                <>
                  <p style={{ color: 'var(--color-text-subtle)', fontSize: '13px', marginBottom: '16px' }}>
                    A composite item is made up of other items. When sold, inventory is deducted from its components.
                    <br />
                    <strong>Precise ingredients:</strong> Deducted per sale (e.g., 1 bun per hot dog)
                    <br />
                    <strong>Bulk ingredients:</strong> Reconciled at session close (e.g., ketchup, relish)
                  </p>

                  {/* Current Components */}
                  <div style={{ marginBottom: '20px' }}>
                    <h3 style={{ color: 'var(--color-text-muted)', marginBottom: '12px', fontSize: '15px' }}>
                      Current Components
                    </h3>
                    {compositeComponents.length === 0 ? (
                      <p style={{ color: 'var(--color-text-muted)', fontSize: '13px' }}>
                        No components yet. This item is not composite.
                      </p>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {compositeComponents.map((comp) => (
                          <div
                            key={comp.componentItemId}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '12px',
                              padding: '10px',
                              background: comp.is_bulk ? 'rgba(59, 130, 246, 0.1)' : 'var(--color-bg-input)',
                              borderRadius: '6px',
                              borderLeft: comp.is_bulk ? '3px solid #3b82f6' : '3px solid transparent'
                            }}
                          >
                            <span style={{ flex: 1, color: 'var(--color-text-muted)' }}>
                              {comp.componentName}
                              {comp.is_bulk && (
                                <span style={{
                                  fontSize: '10px',
                                  marginLeft: '8px',
                                  padding: '2px 6px',
                                  borderRadius: '4px',
                                  backgroundColor: '#dbeafe',
                                  color: '#3b82f6',
                                  fontWeight: '600'
                                }}>BULK</span>
                              )}
                            </span>
                            {comp.is_bulk ? (
                              <span style={{ width: '80px', textAlign: 'center', color: 'var(--color-text-subtle)', fontSize: '12px' }}>
                                ~varies
                              </span>
                            ) : (
                              <input
                                type="number"
                                className="input"
                                step="0.25"
                                min="0.25"
                                value={comp.quantity}
                                onChange={(e) => updateComponentQuantity(comp.componentItemId, e.target.value)}
                                style={{ width: '80px', padding: '6px' }}
                              />
                            )}
                            <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--color-text-subtle)', cursor: 'pointer' }}>
                              <input
                                type="checkbox"
                                checked={comp.is_bulk || false}
                                onChange={() => toggleComponentBulk(comp.componentItemId)}
                                style={{ width: '14px', height: '14px' }}
                              />
                              Bulk
                            </label>
                            <button
                              className="btn btn-danger btn-small"
                              onClick={() => removeComponent(comp.componentItemId)}
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Add Component */}
                  <div style={{ marginBottom: '20px' }}>
                    <h3 style={{ color: 'var(--color-text-muted)', marginBottom: '12px', fontSize: '15px' }}>
                      Add Component
                    </h3>
                    {availableComponents.length === 0 ? (
                      <p style={{ color: 'var(--color-text-muted)', fontSize: '13px' }}>
                        No available items to add as components.
                      </p>
                    ) : (
                      <div style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))',
                        gap: '8px'
                      }}>
                        {availableComponents
                          .filter(item => !compositeComponents.find(c => c.componentItemId === item.id))
                          .map((item) => {
                            const isBulkItem = item.item_type === 'bulk_ingredient' || item.is_supply === 1;
                            return (
                              <button
                                key={item.id}
                                className="btn btn-small"
                                onClick={() => addComponent(item)}
                                style={{
                                  background: isBulkItem ? 'rgba(59, 130, 246, 0.15)' : 'var(--color-border)',
                                  padding: '8px 12px',
                                  textAlign: 'left',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '6px'
                                }}
                              >
                                <span>+ {item.name}</span>
                                {isBulkItem && (
                                  <span style={{
                                    fontSize: '9px',
                                    padding: '1px 4px',
                                    borderRadius: '3px',
                                    backgroundColor: '#3b82f6',
                                    color: 'white',
                                    fontWeight: '600'
                                  }}>B</span>
                                )}
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
                    <button
                      className="btn"
                      onClick={closeCompositeEditor}
                      style={{ background: 'var(--color-text-muted)' }}
                    >
                      Cancel
                    </button>
                    <button
                      className="btn btn-primary"
                      onClick={saveCompositeComponents}
                    >
                      Save Components
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Ingredient Assignment Modal */}
        {pendingIngredient && (
          <div className="modal-overlay" onClick={cancelIngredientAssignment}>
            <div
              className="modal-content"
              onClick={(e) => e.stopPropagation()}
              style={{ maxWidth: '500px', maxHeight: '70vh', overflowY: 'auto' }}
            >
              <h2 style={{ marginBottom: '8px', color: 'var(--color-primary)' }}>
                Assign Ingredient
              </h2>
              <p style={{ color: 'var(--color-text-subtle)', fontSize: '13px', marginBottom: '16px' }}>
                <strong>"{pendingIngredient.name}"</strong> is now an ingredient.
                Which item is it a component of?
              </p>

              {ingredientParentItems.length === 0 ? (
                <p style={{ color: 'var(--color-text-muted)', fontSize: '13px' }}>
                  No sellable or composite items available.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {ingredientParentItems.map((item) => (
                    <button
                      key={item.id}
                      className="btn"
                      onClick={() => assignIngredientToParent(item)}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '10px 14px',
                        background: 'var(--color-bg-input)',
                        border: '1px solid var(--color-border)',
                        textAlign: 'left',
                        cursor: 'pointer'
                      }}
                    >
                      <span style={{ fontWeight: '500', color: 'var(--color-text)' }}>{item.name}</span>
                      <span style={{
                        fontSize: '10px', padding: '2px 6px', borderRadius: '4px', fontWeight: '600',
                        background: item.item_type === 'composite' ? '#ede9fe' : '#dcfce7',
                        color: item.item_type === 'composite' ? '#8b5cf6' : '#22c55e'
                      }}>
                        {item.item_type === 'composite' ? 'Composite' : 'Sellable'}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', marginTop: '16px' }}>
                <button
                  className="btn"
                  onClick={cancelIngredientAssignment}
                  style={{ background: 'var(--color-text-muted)' }}
                >
                  Skip
                </button>
              </div>
            </div>
          </div>
        )}

          {/* Purchases - History & New */}
          {activeSection === 'purchases' && (activeSubSection === 'history' || activeSubSection === 'new') && (
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
              <h2 style={{ fontSize: '18px', color: 'var(--color-primary)', margin: 0 }}>
                Purchase Entry & Stock Updates
              </h2>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  className="btn btn-primary"
                  onClick={() => setShowPurchaseForm(true)}
                >
                  {isPurchaseFormEmpty(purchaseFormData) ? '+ New Purchase' : 'Continue Purchase (draft)'}
                </button>
                <button
                  className="btn"
                  onClick={() => setShowStockUpdateForm(true)}
                  style={{ background: 'var(--color-text-subtle)' }}
                >
                  + Stock Update
                </button>
              </div>
            </div>

            <p style={{ color: 'var(--color-text-subtle)', fontSize: '13px', marginBottom: '16px' }}>
              <strong>New Purchase:</strong> Enter receipts with tax/fees - costs are distributed to calculate true unit costs (reimbursable).<br />
              <strong>Stock Update:</strong> Manual inventory additions without receipts (non-reimbursable).
            </p>

            {/* Pending COGS Banner */}
            {pendingCogsSessions.length > 0 && (
              <div style={{
                background: '#fef3c7',
                border: '1px solid #f59e0b',
                borderRadius: '8px',
                padding: '12px 16px',
                marginBottom: '16px'
              }}>
                <div style={{ fontWeight: '600', color: '#92400e', marginBottom: '8px', fontSize: '14px' }}>
                  Sessions with pending COGS — input receipts then recalculate
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {pendingCogsSessions.map(session => (
                    <div key={session.id} style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '8px 12px',
                      background: 'white',
                      borderRadius: '6px',
                      border: '1px solid #fcd34d'
                    }}>
                      <div>
                        <div style={{ fontWeight: '500', color: 'var(--color-text)', fontSize: '13px' }}>
                          {session.name}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                          {new Date(session.created_at).toLocaleDateString()} — {session.pending_orders} order{session.pending_orders !== 1 ? 's' : ''} pending, {formatCurrency(session.pending_revenue)} revenue
                        </div>
                      </div>
                      <button
                        className="btn btn-small"
                        onClick={() => handleRecalculateCogs(session.id)}
                        disabled={recalculatingCogs === session.id}
                        style={{
                          fontSize: '12px',
                          padding: '4px 12px',
                          background: '#f59e0b',
                          color: 'white',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {recalculatingCogs === session.id ? 'Calculating...' : 'Recalculate COGS'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Purchase History */}
            <h3 style={{ marginBottom: '12px', fontSize: '16px', color: 'var(--color-text-muted)' }}>
              Recent Purchases
            </h3>
            {purchases.length === 0 ? (
              <p style={{ textAlign: 'center', color: 'var(--color-text-subtle)' }}>No purchases yet.</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Vendor</th>
                      <th>Items</th>
                      <th style={{ textAlign: 'right' }}>Total</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {purchases.map((purchase) => (
                      <tr key={purchase.id}>
                        <td style={{ fontSize: '13px' }}>{purchase.purchase_date}</td>
                        <td>{purchase.vendor || '-'}</td>
                        <td>{purchase.item_count} item(s)</td>
                        <td style={{ textAlign: 'right', fontWeight: 'bold', color: 'var(--color-primary)' }}>
                          {formatCurrency(purchase.total)}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '4px' }}>
                            <button
                              className="btn btn-small"
                              onClick={() => loadPurchaseForEdit(purchase.id)}
                              disabled={loadingPurchaseDetails}
                              style={{ padding: '4px 8px', fontSize: '12px' }}
                            >
                              {loadingPurchaseDetails ? '...' : 'View/Edit'}
                            </button>
                            <button
                              className="btn btn-danger btn-small"
                              onClick={() => handleDeletePurchase(purchase.id)}
                              style={{ padding: '4px 8px', fontSize: '12px' }}
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Purchase Form Modal */}
        {showPurchaseForm && (
          <div className="pos-modal-overlay" onClick={closePurchaseForm} style={{ overflowY: 'auto' }}>
            <div className="pos-modal" onClick={(e) => e.stopPropagation()} style={{ width: '95vw', maxWidth: '1100px', overflow: 'visible', marginTop: '20px', marginBottom: '20px' }}>
              <h3 style={{ color: 'var(--color-primary)', marginBottom: '4px' }}>New Purchase Entry</h3>
              <div style={{ fontSize: '12px', color: 'var(--color-text-subtle)', marginBottom: '12px' }}>
                {purchaseDraftSavedAt
                  ? `Draft saved on this device ${formatDateTime(purchaseDraftSavedAt)}. You can close this and continue later.`
                  : 'Entries are saved as a draft on this device while you type.'}
              </div>

              <form onSubmit={handleSubmitPurchase}>
                <div style={{ display: 'flex', gap: '12px', marginBottom: '16px' }}>
                  <div className="form-group" style={{ flex: 1, marginBottom: 0 }}>
                    <label>Vendor</label>
                    <input
                      type="text"
                      className="input"
                      value={purchaseFormData.vendor}
                      onChange={(e) => setPurchaseFormData(prev => ({ ...prev, vendor: e.target.value }))}
                      placeholder="e.g., Costco"
                    />
                  </div>
                  <div className="form-group" style={{ flex: 1, marginBottom: 0 }}>
                    <label>Purchase Date</label>
                    <input
                      type="date"
                      className="input"
                      value={purchaseFormData.purchaseDate}
                      onChange={(e) => setPurchaseFormData(prev => ({ ...prev, purchaseDate: e.target.value }))}
                      required
                    />
                  </div>
                </div>

                {/* Line Items Header with Quick Add */}
                <div className="purchase-toolbar">
                  <h4 style={{ color: 'var(--color-text-muted)', margin: 0 }}>Line Items</h4>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    {purchaseTemplates.length > 0 && (
                      <select
                        className="quick-add-select"
                        value=""
                        onChange={(e) => handleQuickAddTemplate(e.target.value)}
                      >
                        <option value="">Quick Add Template...</option>
                        {purchaseTemplates.map(t => (
                          <option key={t.id} value={t.id}>{t.name} ({t.item_count} items)</option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => setShowCreateTemplateModal(true)}
                      title="Save current items as template"
                    >
                      Save Template
                    </button>
                  </div>
                </div>
                <div style={{ fontSize: '11px', color: 'var(--color-text-subtle)', marginBottom: '8px' }}>
                  <strong>Keyboard:</strong> ↑↓ navigate suggestions • Tab/Enter select • Esc close dropdown
                </div>

                {/* Spreadsheet Table */}
                <div style={{ overflow: 'visible' }}>
                  <table className="purchase-spreadsheet">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th style={{ textAlign: 'center' }}>Qty</th>
                        <th style={{ textAlign: 'right' }}>Line $</th>
                        <th style={{ textAlign: 'center', width: '50px' }}>CRV</th>
                        <th style={{ textAlign: 'right' }}>Total</th>
                        <th style={{ textAlign: 'center' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {purchaseFormData.items.map((item, index) => {
                        const rowTotal = (parseFloat(item.lineTotal) || 0) + ((parseFloat(item.crvPerUnit) || 0) * (parseInt(item.quantity) || 0));
                        return (
                          <tr
                            key={index}
                            ref={el => purchaseRowRefs.current[index] = el}
                            tabIndex={0}
                            onKeyDown={(e) => handlePurchaseKeyDown(e, index)}
                            onFocus={() => setFocusedRowIndex(index)}
                            className={`${focusedRowIndex === index ? 'focused-row' : ''} ${confirmedRows.has(index) ? 'confirmed-row' : ''}`}
                          >
                            {/* Item Cell */}
                            <td className="item-cell">
                              {item.menuItemId ? (
                                <>
                                <div className="purchase-item-selected">
                                  <span>{item.itemName || getAllPurchaseItems().all.find(m => m.id === parseInt(item.menuItemId))?.name}</span>
                                  <button type="button" onClick={(e) => { e.stopPropagation(); handleClearPurchaseItemLink(index); }} title="Clear selection">×</button>
                                </div>
                                {renderSupplyProgramPicker(item, (v) => handlePurchaseItemChange(index, 'chargeProgramId', v))}
                                </>
                              ) : (
                                <>
                                  <input
                                    type="text"
                                    className="spreadsheet-input"
                                    value={purchaseItemSearchQueries[index] || ''}
                                    onChange={(e) => {
                                      setPurchaseItemSearchQueries(prev => ({ ...prev, [index]: e.target.value }));
                                      setPurchaseItemDropdownOpen(index);
                                      setDropdownHighlightIndex(0);
                                    }}
                                    onFocus={() => {
                                      setPurchaseItemDropdownOpen(index);
                                      setDropdownHighlightIndex(0);
                                    }}
                                    onKeyDown={(e) => {
                                      if (purchaseItemDropdownOpen !== index) return;
                                      const { sellableItems, supplyItems, ingredientItems } = getFilteredPurchaseItems(purchaseItemSearchQueries[index]);
                                      const searchQuery = purchaseItemSearchQueries[index] || '';
                                      // Build flat list of all options
                                      const allOptions = [
                                        ...sellableItems.map(mi => ({ type: 'item', item: mi })),
                                        ...ingredientItems.map(mi => ({ type: 'ingredient', item: mi })),
                                        ...supplyItems.map(mi => ({ type: 'supply', item: mi })),
                                        { type: 'create', query: searchQuery },
                                        ...(searchQuery ? [{ type: 'unlinked', query: searchQuery }] : [])
                                      ];
                                      if (e.key === 'ArrowDown') {
                                        e.preventDefault();
                                        setDropdownHighlightIndex(prev => Math.min(prev + 1, allOptions.length - 1));
                                      } else if (e.key === 'ArrowUp') {
                                        e.preventDefault();
                                        setDropdownHighlightIndex(prev => Math.max(prev - 1, 0));
                                      } else if (e.key === 'Tab' || e.key === 'Enter') {
                                        if (allOptions.length > 0 && dropdownHighlightIndex < allOptions.length) {
                                          e.preventDefault();
                                          const selected = allOptions[dropdownHighlightIndex];
                                          if (selected.type === 'item' || selected.type === 'supply' || selected.type === 'ingredient') {
                                            handleSelectPurchaseItem(index, selected.item);
                                          } else if (selected.type === 'create') {
                                            openQuickCreateModal(index, selected.query);
                                          } else if (selected.type === 'unlinked') {
                                            handlePurchaseItemChange(index, 'itemName', selected.query);
                                            setPurchaseItemSearchQueries(prev => ({ ...prev, [index]: '' }));
                                            setPurchaseItemDropdownOpen(null);
                                          }
                                        }
                                      } else if (e.key === 'Escape') {
                                        setPurchaseItemDropdownOpen(null);
                                      }
                                    }}
                                    placeholder="Search item..."
                                  />
                                  {purchaseItemDropdownOpen === index && (
                                    <div className="purchase-item-dropdown">
                                      {(() => {
                                        const { sellableItems, supplyItems, ingredientItems } = getFilteredPurchaseItems(purchaseItemSearchQueries[index]);
                                        const searchQuery = purchaseItemSearchQueries[index] || '';
                                        let optionIndex = 0;
                                        return (
                                          <>
                                            {sellableItems.length > 0 && (
                                              <>
                                                <div className="purchase-item-dropdown-header">MENU ITEMS</div>
                                                {sellableItems.map(mi => {
                                                  const thisIndex = optionIndex++;
                                                  return (
                                                    <div
                                                      key={mi.id}
                                                      className={`purchase-item-dropdown-option ${dropdownHighlightIndex === thisIndex ? 'highlighted' : ''}`}
                                                      onClick={() => handleSelectPurchaseItem(index, mi)}
                                                      onMouseEnter={() => setDropdownHighlightIndex(thisIndex)}
                                                    >
                                                      {mi.name}
                                                    </div>
                                                  );
                                                })}
                                              </>
                                            )}
                                            {ingredientItems.length > 0 && (
                                              <>
                                                <div className="purchase-item-dropdown-header">INGREDIENTS</div>
                                                {ingredientItems.map(mi => {
                                                  const thisIndex = optionIndex++;
                                                  return (
                                                    <div
                                                      key={mi.id}
                                                      className={`purchase-item-dropdown-option ${dropdownHighlightIndex === thisIndex ? 'highlighted' : ''}`}
                                                      onClick={() => handleSelectPurchaseItem(index, mi)}
                                                      onMouseEnter={() => setDropdownHighlightIndex(thisIndex)}
                                                      style={{ color: 'var(--color-accent)' }}
                                                    >
                                                      {mi.name} <span style={{ fontSize: '10px' }}>(ingredient)</span>
                                                    </div>
                                                  );
                                                })}
                                              </>
                                            )}
                                            {supplyItems.length > 0 && (
                                              <>
                                                <div className="purchase-item-dropdown-header">SUPPLIES</div>
                                                {supplyItems.map(mi => {
                                                  const thisIndex = optionIndex++;
                                                  return (
                                                    <div
                                                      key={mi.id}
                                                      className={`purchase-item-dropdown-option ${dropdownHighlightIndex === thisIndex ? 'highlighted' : ''}`}
                                                      onClick={() => handleSelectPurchaseItem(index, mi)}
                                                      onMouseEnter={() => setDropdownHighlightIndex(thisIndex)}
                                                      style={{ color: 'var(--color-text-muted)' }}
                                                    >
                                                      {mi.name} <span style={{ fontSize: '10px' }}>(supply)</span>
                                                    </div>
                                                  );
                                                })}
                                              </>
                                            )}
                                            {(() => {
                                              const createIndex = optionIndex++;
                                              return (
                                                <div
                                                  className={`purchase-item-dropdown-option ${dropdownHighlightIndex === createIndex ? 'highlighted' : ''}`}
                                                  onClick={() => openQuickCreateModal(index, searchQuery)}
                                                  onMouseEnter={() => setDropdownHighlightIndex(createIndex)}
                                                >
                                                  + Create "{searchQuery || 'new item'}"
                                                </div>
                                              );
                                            })()}
                                            {searchQuery && (() => {
                                              const unlinkedIndex = optionIndex++;
                                              return (
                                                <div
                                                  className={`purchase-item-dropdown-option ${dropdownHighlightIndex === unlinkedIndex ? 'highlighted' : ''}`}
                                                  onClick={() => {
                                                    handlePurchaseItemChange(index, 'itemName', searchQuery);
                                                    setPurchaseItemSearchQueries(prev => ({ ...prev, [index]: '' }));
                                                    setPurchaseItemDropdownOpen(null);
                                                  }}
                                                  onMouseEnter={() => setDropdownHighlightIndex(unlinkedIndex)}
                                                  style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}
                                                >
                                                  Use "{searchQuery}" without linking
                                                </div>
                                              );
                                            })()}
                                          </>
                                        );
                                      })()}
                                    </div>
                                  )}
                                </>
                              )}
                              {!item.menuItemId && item.itemName && (
                                <div className="purchase-unlinked-warning">⚠ {item.itemName}</div>
                              )}
                            </td>

                            {/* Qty Cell */}
                            <td className="qty-cell">
                              <input
                                type="number"
                                className="spreadsheet-input"
                                min="1"
                                value={item.quantity}
                                onChange={(e) => handlePurchaseItemChange(index, 'quantity', e.target.value)}
                                placeholder="0"
                                style={{ textAlign: 'center' }}
                              />
                              {purchaseItemHints[index]?.lastQty && (
                                <span className="purchase-hint">L:{purchaseItemHints[index].lastQty}</span>
                              )}
                            </td>

                            {/* Line Total Cell */}
                            <td className="currency-cell">
                              <input
                                type="number"
                                className="spreadsheet-input"
                                step="0.01"
                                min="0"
                                value={item.lineTotal}
                                onChange={(e) => handlePurchaseItemChange(index, 'lineTotal', e.target.value)}
                                placeholder="0.00"
                              />
                            </td>

                            {/* CRV Toggle */}
                            <td style={{ textAlign: 'center' }}>
                              <button
                                type="button"
                                onClick={() => handlePurchaseItemChange(index, 'crvPerUnit', item.crvPerUnit ? '' : '0.05')}
                                style={{
                                  padding: '4px 8px',
                                  fontSize: '11px',
                                  fontWeight: '600',
                                  border: '1px solid',
                                  borderRadius: '4px',
                                  cursor: 'pointer',
                                  background: item.crvPerUnit ? '#dcfce7' : 'var(--color-bg-input)',
                                  color: item.crvPerUnit ? '#16a34a' : 'var(--color-text-muted)',
                                  borderColor: item.crvPerUnit ? '#22c55e' : 'var(--color-border)'
                                }}
                              >
                                {item.crvPerUnit ? 'CRV' : 'No'}
                              </button>
                            </td>

                            {/* Total Cell (readonly) */}
                            <td className="total-cell">
                              {formatCurrency(rowTotal)}
                            </td>

                            {/* Actions Cell */}
                            <td className="actions-cell">
                              <button type="button" className="btn btn-small" onClick={(e) => { e.stopPropagation(); duplicatePurchaseItem(index); }} title="Duplicate row">+</button>
                              {purchaseFormData.items.length > 1 && (
                                <button type="button" className="btn btn-danger btn-small" onClick={(e) => { e.stopPropagation(); removePurchaseItem(index); }} title="Remove row">×</button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {renderCostWarnings(purchaseFormData.items)}

                <button
                  type="button"
                  className="btn btn-small"
                  onClick={addPurchaseItem}
                  style={{ marginBottom: '16px' }}
                >
                  + Add Row
                </button>

                {/* Create Template Modal */}
                {showCreateTemplateModal && (
                  <div className="modal-overlay" onClick={() => setShowCreateTemplateModal(false)}>
                    <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '400px' }}>
                      <h3 style={{ marginBottom: '16px' }}>Save as Template</h3>
                      <div className="form-group">
                        <label>Template Name</label>
                        <input
                          type="text"
                          className="input"
                          value={newTemplateName}
                          onChange={(e) => setNewTemplateName(e.target.value)}
                          placeholder="e.g., Condiments Restock"
                        />
                      </div>
                      <p style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginBottom: '16px' }}>
                        This will save {purchaseFormData.items.filter(i => i.menuItemId || i.itemName).length} items as a reusable template.
                      </p>
                      <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                        <button type="button" className="btn" onClick={() => setShowCreateTemplateModal(false)}>Cancel</button>
                        <button type="button" className="btn btn-primary" onClick={handleSaveAsTemplate}>Save Template</button>
                      </div>
                    </div>
                  </div>
                )}

                <h4 style={{ color: 'var(--color-text-muted)', marginBottom: '8px' }}>Overhead Costs</h4>
                <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' }}>
                  <div className="form-group" style={{ flex: 1, minWidth: '100px', marginBottom: 0 }}>
                    <label>Tax</label>
                    <input
                      type="number"
                      className="input"
                      step="0.01"
                      min="0"
                      value={purchaseFormData.tax}
                      onChange={(e) => setPurchaseFormData(prev => ({ ...prev, tax: e.target.value }))}
                      placeholder="0.00"
                    />
                  </div>
                  <div className="form-group" style={{ flex: 1, minWidth: '100px', marginBottom: 0 }}>
                    <label>Delivery Fee</label>
                    <input
                      type="number"
                      className="input"
                      step="0.01"
                      min="0"
                      value={purchaseFormData.deliveryFee}
                      onChange={(e) => setPurchaseFormData(prev => ({ ...prev, deliveryFee: e.target.value }))}
                      placeholder="0.00"
                    />
                  </div>
                  <div className="form-group" style={{ flex: 1, minWidth: '100px', marginBottom: 0 }}>
                    <label>Other Fees</label>
                    <input
                      type="number"
                      className="input"
                      step="0.01"
                      min="0"
                      value={purchaseFormData.otherFees}
                      onChange={(e) => setPurchaseFormData(prev => ({ ...prev, otherFees: e.target.value }))}
                      placeholder="0.00"
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label>Notes</label>
                  <input
                    type="text"
                    className="input"
                    value={purchaseFormData.notes}
                    onChange={(e) => setPurchaseFormData(prev => ({ ...prev, notes: e.target.value }))}
                    placeholder="Optional notes..."
                  />
                </div>

                {/* Purchase Summary */}
                <div style={{
                  background: 'var(--color-bg-input)',
                  padding: '12px',
                  borderRadius: '8px',
                  marginBottom: '16px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span style={{ color: 'var(--color-text-subtle)' }}>Subtotal:</span>
                    <span style={{ color: 'var(--color-text-muted)' }}>{formatCurrency(calculatePurchaseSubtotal())}</span>
                  </div>
                  {calculatePurchaseCrv() > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ color: 'var(--color-text-subtle)' }}>CRV:</span>
                      <span style={{ color: 'var(--color-text-muted)' }}>{formatCurrency(calculatePurchaseCrv())}</span>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span style={{ color: 'var(--color-text-subtle)' }}>Overhead:</span>
                    <span style={{ color: 'var(--color-text-muted)' }}>
                      {formatCurrency((parseFloat(purchaseFormData.tax) || 0) + (parseFloat(purchaseFormData.deliveryFee) || 0) + (parseFloat(purchaseFormData.otherFees) || 0))}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', borderTop: '1px solid var(--color-border)', paddingTop: '8px' }}>
                    <span style={{ color: 'var(--color-primary)' }}>Total:</span>
                    <span style={{ color: 'var(--color-primary)' }}>{formatCurrency(calculatePurchaseTotal())}</span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" className="btn btn-danger" onClick={discardPurchaseDraft} style={{ flex: 0 }}>
                    Discard
                  </button>
                  <button type="button" className="btn" onClick={closePurchaseForm} style={{ flex: 1 }}>
                    Close (keep draft)
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={submittingPurchase}
                    style={{ flex: 1 }}
                  >
                    {submittingPurchase ? 'Saving...' : 'Save Purchase'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Edit Purchase Modal */}
        {editingPurchaseId && editingPurchaseData && (
          <div className="pos-modal-overlay" onClick={() => { setEditingPurchaseId(null); setEditingPurchaseData(null); }}>
            <div className="pos-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '700px', maxHeight: '90vh', overflow: 'auto' }}>
              <h3 style={{ color: 'var(--color-primary)', marginBottom: '16px' }}>Edit Purchase #{editingPurchaseId}</h3>

              <form onSubmit={handleUpdatePurchase}>
                <div style={{ display: 'flex', gap: '12px', marginBottom: '16px' }}>
                  <div className="form-group" style={{ flex: 1, marginBottom: 0 }}>
                    <label>Vendor</label>
                    <input
                      type="text"
                      className="input"
                      value={editingPurchaseData.vendor}
                      onChange={(e) => setEditingPurchaseData(prev => ({ ...prev, vendor: e.target.value }))}
                      placeholder="e.g., Costco"
                    />
                  </div>
                  <div className="form-group" style={{ flex: 1, marginBottom: 0 }}>
                    <label>Purchase Date</label>
                    <input
                      type="date"
                      className="input"
                      value={editingPurchaseData.purchaseDate}
                      onChange={(e) => setEditingPurchaseData(prev => ({ ...prev, purchaseDate: e.target.value }))}
                      required
                    />
                  </div>
                </div>

                <h4 style={{ color: 'var(--color-text-muted)', marginBottom: '8px' }}>Line Items</h4>
                {editingPurchaseData.items.map((item, index) => (
                  <div key={index} style={{
                    background: 'var(--color-bg-input)',
                    padding: '12px',
                    borderRadius: '8px',
                    marginBottom: '8px'
                  }}>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                      <div className="form-group" style={{ flex: 2, minWidth: '150px', marginBottom: 0 }}>
                        <label>Item Name</label>
                        <input
                          type="text"
                          className="input"
                          value={item.itemName}
                          onChange={(e) => handleEditPurchaseItemChange(index, 'itemName', e.target.value)}
                          placeholder="Item name"
                          required
                        />
                        {renderSupplyProgramPicker(item, (v) => handleEditPurchaseItemChange(index, 'chargeProgramId', v))}
                      </div>
                      <div className="form-group" style={{ flex: 1, minWidth: '70px', marginBottom: 0 }}>
                        <label>Qty</label>
                        <input
                          type="number"
                          className="input"
                          min="1"
                          value={item.quantity}
                          onChange={(e) => handleEditPurchaseItemChange(index, 'quantity', e.target.value)}
                          required
                        />
                      </div>
                      <div className="form-group" style={{ flex: 1, minWidth: '80px', marginBottom: 0 }}>
                        <label>Line Total</label>
                        <input
                          type="number"
                          className="input"
                          step="0.01"
                          min="0"
                          value={item.lineTotal}
                          onChange={(e) => handleEditPurchaseItemChange(index, 'lineTotal', e.target.value)}
                          required
                        />
                      </div>
                      <div className="form-group" style={{ flex: 0, minWidth: '50px', marginBottom: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                        <label>CRV</label>
                        <button
                          type="button"
                          onClick={() => handleEditPurchaseItemChange(index, 'crvPerUnit', item.crvPerUnit ? '' : '0.05')}
                          style={{
                            padding: '6px 10px',
                            fontSize: '12px',
                            fontWeight: '600',
                            border: '1px solid',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            background: item.crvPerUnit ? '#dcfce7' : 'var(--color-bg-input)',
                            color: item.crvPerUnit ? '#16a34a' : 'var(--color-text-muted)',
                            borderColor: item.crvPerUnit ? '#22c55e' : 'var(--color-border)'
                          }}
                        >
                          {item.crvPerUnit ? 'Yes' : 'No'}
                        </button>
                      </div>
                      {editingPurchaseData.items.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-danger btn-small"
                          onClick={() => removeEditPurchaseItem(index)}
                          style={{ padding: '6px 10px' }}
                        >
                          X
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {renderCostWarnings(editingPurchaseData.items)}

                <button
                  type="button"
                  className="btn btn-small"
                  onClick={addEditPurchaseItem}
                  style={{ marginBottom: '16px' }}
                >
                  + Add Item
                </button>

                <h4 style={{ color: 'var(--color-text-muted)', marginBottom: '8px' }}>Overhead Costs</h4>
                <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' }}>
                  <div className="form-group" style={{ flex: 1, minWidth: '100px', marginBottom: 0 }}>
                    <label>Tax</label>
                    <input
                      type="number"
                      className="input"
                      step="0.01"
                      min="0"
                      value={editingPurchaseData.tax}
                      onChange={(e) => setEditingPurchaseData(prev => ({ ...prev, tax: e.target.value }))}
                    />
                  </div>
                  <div className="form-group" style={{ flex: 1, minWidth: '100px', marginBottom: 0 }}>
                    <label>Delivery Fee</label>
                    <input
                      type="number"
                      className="input"
                      step="0.01"
                      min="0"
                      value={editingPurchaseData.deliveryFee}
                      onChange={(e) => setEditingPurchaseData(prev => ({ ...prev, deliveryFee: e.target.value }))}
                    />
                  </div>
                  <div className="form-group" style={{ flex: 1, minWidth: '100px', marginBottom: 0 }}>
                    <label>Other Fees</label>
                    <input
                      type="number"
                      className="input"
                      step="0.01"
                      min="0"
                      value={editingPurchaseData.otherFees}
                      onChange={(e) => setEditingPurchaseData(prev => ({ ...prev, otherFees: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label>Notes</label>
                  <input
                    type="text"
                    className="input"
                    value={editingPurchaseData.notes}
                    onChange={(e) => setEditingPurchaseData(prev => ({ ...prev, notes: e.target.value }))}
                    placeholder="Optional notes..."
                  />
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" className="btn" onClick={() => { setEditingPurchaseId(null); setEditingPurchaseData(null); }} style={{ flex: 1 }}>
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={submittingPurchase}
                    style={{ flex: 1 }}
                  >
                    {submittingPurchase ? 'Saving...' : 'Update Purchase'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Quick Create Item Modal */}
        {showQuickCreateModal && (
          <div className="pos-modal-overlay" onClick={() => setShowQuickCreateModal(false)}>
            <div className="pos-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '400px' }}>
              <h3 style={{ color: 'var(--color-primary)', marginBottom: '16px' }}>Create New Item</h3>
              <p style={{ color: 'var(--color-text-muted)', fontSize: '13px', marginBottom: '16px' }}>
                Create a new inventory item to link to this purchase.
              </p>

              <form onSubmit={handleQuickCreateItem}>
                <div className="form-group">
                  <label>Item Name</label>
                  <input
                    type="text"
                    className="input"
                    value={quickCreateData.name}
                    onChange={(e) => setQuickCreateData(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="e.g., Hot Dog Buns"
                    required
                    autoFocus
                  />
                </div>

                <div className="form-group">
                  <label>Item Type</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '8px' }}>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="itemType"
                        checked={quickCreateData.itemType === 'menu'}
                        onChange={() => setQuickCreateData(prev => ({ ...prev, itemType: 'menu', componentOf: '' }))}
                        style={{ marginTop: '3px' }}
                      />
                      <div>
                        <strong>Menu Item</strong>
                        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>Sellable item on the menu</div>
                      </div>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="itemType"
                        checked={quickCreateData.itemType === 'supply'}
                        onChange={() => setQuickCreateData(prev => ({ ...prev, itemType: 'supply', componentOf: '', price: '' }))}
                        style={{ marginTop: '3px' }}
                      />
                      <div>
                        <strong>Supply</strong>
                        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>Plates, utensils, etc. (not sold)</div>
                      </div>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="itemType"
                        checked={quickCreateData.itemType === 'component'}
                        onChange={() => setQuickCreateData(prev => ({ ...prev, itemType: 'component' }))}
                        style={{ marginTop: '3px' }}
                      />
                      <div>
                        <strong>Component</strong>
                        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>Ingredient of another menu item</div>
                      </div>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="itemType"
                        checked={quickCreateData.itemType === 'producer'}
                        onChange={() => setQuickCreateData(prev => ({ ...prev, itemType: 'producer', componentOf: '', price: '' }))}
                        style={{ marginTop: '3px' }}
                      />
                      <div>
                        <strong>Producer</strong>
                        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>Bulk item (e.g., condiments) - tracked by fill %</div>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Parent selection - required for Component type */}
                {quickCreateData.itemType === 'component' && (
                  <>
                    <div className="form-group">
                      <label>Component of *</label>
                      <select
                        className="input"
                        value={quickCreateData.componentOf}
                        onChange={(e) => setQuickCreateData(prev => ({ ...prev, componentOf: e.target.value }))}
                        required
                      >
                        <option value="">-- Select parent item --</option>
                        {menuItems.filter(m => m.price !== null && !m.is_supply).map(item => (
                          <option key={item.id} value={item.id}>{item.name}</option>
                        ))}
                      </select>
                      <small style={{ color: 'var(--color-text-muted)', fontSize: '11px' }}>
                        This item will be linked as an ingredient of the selected menu item
                      </small>
                    </div>
                    <div className="form-group">
                      <label>Quantity per serving *</label>
                      <input
                        type="number"
                        className="input"
                        step="0.01"
                        min="0.01"
                        value={quickCreateData.componentQuantity}
                        onChange={(e) => setQuickCreateData(prev => ({ ...prev, componentQuantity: e.target.value }))}
                        placeholder="1"
                        required
                      />
                      <small style={{ color: 'var(--color-text-muted)', fontSize: '11px' }}>
                        How many of this item are used per serving of the parent item
                      </small>
                    </div>
                  </>
                )}

                {/* Price field - required for Menu Item, optional for Component */}
                {quickCreateData.itemType === 'menu' && (
                  <div className="form-group">
                    <label>Selling Price *</label>
                    <input
                      type="number"
                      className="input"
                      step="0.01"
                      min="0"
                      value={quickCreateData.price}
                      onChange={(e) => setQuickCreateData(prev => ({ ...prev, price: e.target.value }))}
                      placeholder="2.00"
                      required
                    />
                    <small style={{ color: 'var(--color-text-muted)', fontSize: '11px' }}>
                      The price customers pay for this item
                    </small>
                  </div>
                )}

                {quickCreateData.itemType === 'component' && (
                  <div className="form-group">
                    <label>Selling Price (optional)</label>
                    <input
                      type="number"
                      className="input"
                      step="0.01"
                      min="0"
                      value={quickCreateData.price}
                      onChange={(e) => setQuickCreateData(prev => ({ ...prev, price: e.target.value }))}
                      placeholder="0.00"
                    />
                    <small style={{ color: 'var(--color-text-muted)', fontSize: '11px' }}>
                      Only enter if this component is also sold separately on the menu
                    </small>
                  </div>
                )}

                <div className="form-group">
                  <label>Unit Cost (optional)</label>
                  <input
                    type="number"
                    className="input"
                    step="0.01"
                    min="0"
                    value={quickCreateData.unitCost}
                    onChange={(e) => setQuickCreateData(prev => ({ ...prev, unitCost: e.target.value }))}
                    placeholder="0.00"
                  />
                  <small style={{ color: 'var(--color-text-muted)', fontSize: '11px' }}>
                    Default cost per unit (can be overridden by purchase)
                  </small>
                </div>

                <div style={{ display: 'flex', gap: '12px', marginTop: '24px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowQuickCreateModal(false)}
                    style={{ flex: 1 }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    style={{ flex: 1 }}
                    disabled={quickCreateLoading}
                  >
                    {quickCreateLoading ? 'Creating...' : 'Create & Link'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Stock Update Modal */}
        {showStockUpdateForm && (
          <div className="pos-modal-overlay" onClick={resetStockUpdateForm}>
            <div className="pos-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '400px' }}>
              <h3 style={{ color: 'var(--color-primary)', marginBottom: '16px' }}>Manual Stock Update</h3>
              <p style={{ color: 'var(--color-text-subtle)', fontSize: '13px', marginBottom: '16px' }}>
                Add inventory without a receipt. These items are <strong>non-reimbursable</strong>.
              </p>

              <form onSubmit={handleSubmitStockUpdate}>
                <div className="form-group">
                  <label>Menu Item</label>
                  <select
                    className="input"
                    value={stockUpdateData.menuItemId}
                    onChange={(e) => setStockUpdateData(prev => ({ ...prev, menuItemId: e.target.value }))}
                    required
                  >
                    <option value="">-- Select Item --</option>
                    {getSellableMenuItems().map(mi => (
                      <option key={mi.id} value={mi.id}>{mi.name}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label>Quantity to Add</label>
                  <input
                    type="number"
                    className="input"
                    min="1"
                    value={stockUpdateData.quantity}
                    onChange={(e) => setStockUpdateData(prev => ({ ...prev, quantity: e.target.value }))}
                    placeholder="e.g., 24"
                    required
                  />
                </div>

                <div className="form-group">
                  <label>Unit Cost (optional)</label>
                  <input
                    type="number"
                    className="input"
                    step="0.01"
                    min="0"
                    value={stockUpdateData.unitCost}
                    onChange={(e) => setStockUpdateData(prev => ({ ...prev, unitCost: e.target.value }))}
                    placeholder="e.g., 0.50"
                  />
                </div>

                <div className="form-group">
                  <label>Notes</label>
                  <input
                    type="text"
                    className="input"
                    value={stockUpdateData.notes}
                    onChange={(e) => setStockUpdateData(prev => ({ ...prev, notes: e.target.value }))}
                    placeholder="e.g., Donation from parent"
                  />
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" className="btn" onClick={resetStockUpdateForm} style={{ flex: 1 }}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
                    Add Stock
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

          {/* Inventory - Stock */}
          {activeSection === 'inventory' && activeSubSection === 'stock' && (
            <InventoryStockSection
              inventoryItems={inventoryItems}
              onViewLots={handleViewLots}
              onOpenAdjustment={handleOpenAdjustment}
              onRefresh={refreshInventoryData}
              isRefreshing={refreshingInventory}
              onMarkUsage={handleMarkUsage}
              onToggleLiquid={handleToggleLiquid}
              onOpenVerification={() => setShowVerificationModal(true)}
            />
          )}

        {/* Inventory Lots Modal */}
        {selectedInventoryItem && !showAdjustmentForm && (
          <div className="pos-modal-overlay" onClick={handleCloseLotsView}>
            <div className="pos-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '500px', maxHeight: '80vh', overflow: 'auto' }}>
              <h3 style={{ color: 'var(--color-primary)', marginBottom: '16px' }}>
                {selectedInventoryItem.name} - FIFO Lots
              </h3>
              <p style={{ color: 'var(--color-text-subtle)', fontSize: '13px', marginBottom: '16px' }}>
                Inventory is sold using FIFO (First In, First Out). Oldest lots are used first.
              </p>

              {inventoryLots.length === 0 ? (
                <p style={{ textAlign: 'center', color: 'var(--color-text-subtle)' }}>No inventory lots found.</p>
              ) : (
                <table style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>Purchase Date</th>
                      <th style={{ textAlign: 'center' }}>Remaining</th>
                      <th style={{ textAlign: 'right' }}>Unit Cost</th>
                      <th style={{ textAlign: 'center' }}>Reimb.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inventoryLots.map((lot) => (
                      <tr key={lot.id}>
                        <td style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
                          {lot.purchase_date}
                          {lot.vendor && <span style={{ color: 'var(--color-text-subtle)', marginLeft: '4px' }}>({lot.vendor})</span>}
                        </td>
                        <td style={{ textAlign: 'center', fontWeight: 'bold' }}>
                          {lot.quantity_remaining} / {lot.quantity_original}
                        </td>
                        <td style={{ textAlign: 'right', color: 'var(--color-text-subtle)' }}>
                          {formatCurrency(lot.unit_cost)}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          {lot.is_reimbursable ? (
                            <span style={{ color: 'var(--color-primary)' }}>Yes</span>
                          ) : (
                            <span style={{ color: 'var(--color-warning)' }}>No</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              <button
                className="btn"
                onClick={handleCloseLotsView}
                style={{ marginTop: '16px', width: '100%' }}
              >
                Close
              </button>
            </div>
          </div>
        )}

        {/* Inventory Adjustment Modal */}
        {showAdjustmentForm && selectedInventoryItem && (
          <div className="pos-modal-overlay" onClick={handleCloseAdjustment}>
            <div className="pos-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '400px' }}>
              <h3 style={{ color: 'var(--color-primary)', marginBottom: '16px' }}>
                Adjust: {selectedInventoryItem.name}
              </h3>
              <p style={{ color: 'var(--color-text-subtle)', fontSize: '13px', marginBottom: '16px' }}>
                Current on hand: <strong>{selectedInventoryItem.quantity_on_hand || 0}</strong>
              </p>

              <form onSubmit={handleSubmitAdjustment}>
                <div className="form-group">
                  <label>Adjustment Type</label>
                  <select
                    className="input"
                    value={adjustmentData.adjustmentType}
                    onChange={(e) => setAdjustmentData(prev => ({ ...prev, adjustmentType: e.target.value }))}
                    required
                  >
                    <option value="lost">Lost</option>
                    <option value="wasted">Wasted / Spoiled</option>
                    <option value="donated">Donated</option>
                    <option value="count_adjustment">Count Adjustment (+/-)</option>
                  </select>
                </div>

                <div className="form-group">
                  <label>
                    {adjustmentData.adjustmentType === 'count_adjustment'
                      ? 'Quantity Change (+ or -)'
                      : 'Quantity to Remove'}
                  </label>
                  <input
                    type="number"
                    className="input"
                    value={adjustmentData.quantity}
                    onChange={(e) => setAdjustmentData(prev => ({ ...prev, quantity: e.target.value }))}
                    placeholder={adjustmentData.adjustmentType === 'count_adjustment' ? 'e.g., -5 or +3' : 'e.g., 5'}
                    required
                  />
                </div>

                <div className="form-group">
                  <label>Notes</label>
                  <input
                    type="text"
                    className="input"
                    value={adjustmentData.notes}
                    onChange={(e) => setAdjustmentData(prev => ({ ...prev, notes: e.target.value }))}
                    placeholder="Reason for adjustment..."
                  />
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" className="btn" onClick={handleCloseAdjustment} style={{ flex: 1 }}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
                    Apply Adjustment
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

          {/* Inventory - Lots */}
          {activeSection === 'inventory' && activeSubSection === 'lots' && (
            <InventoryLotsSection
              inventoryItems={inventoryItems}
              selectedInventoryItem={selectedInventoryItem}
              setSelectedInventoryItem={setSelectedInventoryItem}
              inventoryLots={inventoryLots}
              inventoryTransactions={inventoryTransactions}
              sessionSales={inventorySessionSales}
              componentUsage={inventoryComponentUsage}
              onFetchLots={fetchInventoryLots}
            />
          )}

          {/* Inventory - Movements */}
          {activeSection === 'inventory' && activeSubSection === 'movements' && (
            <InventoryMovementsSection
              loadingTransactions={loadingTransactions}
              inventoryTransactions={inventoryTransactions}
            />
          )}

          {/* Inventory - Count */}
          {activeSection === 'inventory' && activeSubSection === 'count' && (
            <InventoryCountSection
              inventoryItems={inventoryItems}
              setError={setError}
              setSuccess={setSuccess}
              fetchInventory={fetchInventory}
            />
          )}

          {/* Purchases - Stock Update */}
          {activeSection === 'purchases' && activeSubSection === 'stock' && (
            <div className="card">
              <h2 style={{ marginBottom: '16px', fontSize: '18px', color: 'var(--color-primary)' }}>
                Manual Stock Update
              </h2>
              <p style={{ color: 'var(--color-text-subtle)', fontSize: '13px', marginBottom: '16px' }}>
                Add inventory without a receipt. These items are marked as <strong style={{ color: 'var(--color-warning)' }}>non-reimbursable</strong>.
              </p>

              <form onSubmit={handleSubmitStockUpdate} style={{ maxWidth: '400px' }}>
                <div className="form-group">
                  <label>Menu Item</label>
                  <select
                    className="input"
                    value={stockUpdateData.menuItemId}
                    onChange={(e) => setStockUpdateData(prev => ({ ...prev, menuItemId: e.target.value }))}
                    required
                  >
                    <option value="">-- Select Item --</option>
                    {getSellableMenuItems().map(mi => (
                      <option key={mi.id} value={mi.id}>{mi.name}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label>Quantity to Add</label>
                  <input
                    type="number"
                    className="input"
                    min="1"
                    value={stockUpdateData.quantity}
                    onChange={(e) => setStockUpdateData(prev => ({ ...prev, quantity: e.target.value }))}
                    placeholder="e.g., 24"
                    required
                  />
                </div>

                <div className="form-group">
                  <label>Unit Cost (optional)</label>
                  <input
                    type="number"
                    className="input"
                    step="0.01"
                    min="0"
                    value={stockUpdateData.unitCost}
                    onChange={(e) => setStockUpdateData(prev => ({ ...prev, unitCost: e.target.value }))}
                    placeholder="e.g., 0.50"
                  />
                </div>

                <div className="form-group">
                  <label>Notes</label>
                  <input
                    type="text"
                    className="input"
                    value={stockUpdateData.notes}
                    onChange={(e) => setStockUpdateData(prev => ({ ...prev, notes: e.target.value }))}
                    placeholder="e.g., Donation from parent"
                  />
                </div>

                <button type="submit" className="btn btn-primary">
                  Add Stock
                </button>
              </form>
            </div>
          )}

          {/* Programs - Charges */}
          {activeSection === 'programs' && activeSubSection === 'charges' && (
            <div>
              <h1 className="page-title">Program Charges</h1>

              {loadingCharges ? (
                <div className="card"><p style={{ color: 'var(--color-text-subtle)', textAlign: 'center' }}>Loading charges...</p></div>
              ) : (
                <>
                  {/* Summary by Program */}
                  <div className="card" style={{ marginBottom: '16px' }}>
                    <h2 style={{ marginBottom: '16px', fontSize: '16px', color: 'var(--color-primary)' }}>
                      Charges by Program
                    </h2>
                    {programChargesSummary.length === 0 ? (
                      <p style={{ color: 'var(--color-text-subtle)', textAlign: 'center' }}>No charges recorded.</p>
                    ) : (
                      <div style={{ overflowX: 'auto' }}>
                        <table>
                          <thead>
                            <tr>
                              <th>Program</th>
                              <th style={{ textAlign: 'center' }}># Charges</th>
                              <th style={{ textAlign: 'right' }}>Comps</th>
                              <th style={{ textAlign: 'right' }}>Discounts</th>
                              <th style={{ textAlign: 'right' }}>Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {programChargesSummary.filter(p => p.total_charged > 0).map(p => (
                              <tr key={p.program_id}>
                                <td>{p.program_name}</td>
                                <td style={{ textAlign: 'center' }}>{p.charge_count}</td>
                                <td style={{ textAlign: 'right', color: 'var(--color-warning)' }}>{formatCurrency(p.total_comps)}</td>
                                <td style={{ textAlign: 'right', color: 'var(--color-warning)' }}>{formatCurrency(p.total_discounts)}</td>
                                <td style={{ textAlign: 'right', fontWeight: 'bold', color: 'var(--color-danger)' }}>{formatCurrency(p.total_charged)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Charge History */}
                  <div className="card">
                    <h2 style={{ marginBottom: '16px', fontSize: '16px', color: 'var(--color-primary)' }}>
                      Recent Charges
                    </h2>
                    {programCharges.length === 0 ? (
                      <p style={{ color: 'var(--color-text-subtle)', textAlign: 'center' }}>No charges recorded yet.</p>
                    ) : (
                      <div style={{ overflowX: 'auto' }}>
                        <table>
                          <thead>
                            <tr>
                              <th>Date</th>
                              <th>Session</th>
                              <th>Program</th>
                              <th>Type</th>
                              <th style={{ textAlign: 'right' }}>Amount</th>
                              <th>Reason</th>
                            </tr>
                          </thead>
                          <tbody>
                            {programCharges.map(charge => (
                              <tr key={charge.id}>
                                <td style={{ fontSize: '12px', whiteSpace: 'nowrap' }}>
                                  {new Date(charge.created_at).toLocaleDateString()}
                                </td>
                                <td>{charge.session_name || '—'}</td>
                                <td>{charge.program_name}</td>
                                <td>
                                  <span style={{
                                    padding: '2px 8px',
                                    borderRadius: '4px',
                                    fontSize: '11px',
                                    background: charge.charge_type === 'comp' ? 'rgba(234, 179, 8, 0.2)' : 'rgba(249, 115, 22, 0.2)',
                                    color: 'var(--color-warning)'
                                  }}>
                                    {charge.charge_type}
                                  </span>
                                </td>
                                <td style={{ textAlign: 'right', color: 'var(--color-danger)' }}>{formatCurrency(charge.amount)}</td>
                                <td style={{ fontSize: '12px', color: 'var(--color-text-subtle)' }}>{charge.reason || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Financials - Reimbursement */}
          {activeSection === 'financials' && activeSubSection === 'books-check' && (
            <BooksCheckSection />
          )}

          {activeSection === 'financials' && activeSubSection === 'reimbursement' && (
            <ReimbursementSection
              loadingReimbursement={loadingReimbursement}
              reimbursementData={reimbursementData}
              reimbursementLedger={reimbursementLedger}
              onPaid={(amount) => { setSuccess(`Recorded a cash payment of $${amount.toFixed(2)} to the purchaser`); fetchReimbursementData(); fetchData(); }}
            />
          )}

          {/* Financials - CashApp */}
          {activeSection === 'financials' && activeSubSection === 'cashapp' && (
            <CashAppSection
              cashAppBalance={cashAppBalance}
              showWithdrawModal={showWithdrawModal}
              setShowWithdrawModal={setShowWithdrawModal}
              withdrawAmount={withdrawAmount}
              setWithdrawAmount={setWithdrawAmount}
              onWithdraw={handleCashAppWithdraw}
            />
          )}

          {/* Financials - Losses */}
          {activeSection === 'financials' && activeSubSection === 'losses' && (
            <LossesSection
              losses={losses}
              lossesSummary={lossesSummary}
              showAddLossForm={showAddLossForm}
              setShowAddLossForm={setShowAddLossForm}
              lossFormData={lossFormData}
              setLossFormData={setLossFormData}
              sessions={sessions}
              programs={programs}
              onAddLoss={handleAddLoss}
              onDeleteLoss={handleDeleteLoss}
            />
          )}

          {/* Reports Section */}
          {activeSection === 'reports' && (
            <ReportsSection
              reportStartDate={reportStartDate}
              setReportStartDate={setReportStartDate}
              reportEndDate={reportEndDate}
              setReportEndDate={setReportEndDate}
              reportSummary={reportSummary}
              loadingReport={loadingReport}
              onFetchReport={fetchReportSummary}
              onClearFilters={() => { setReportStartDate(''); setReportEndDate(''); setSelectedReport(''); setReportData([]); setReportSessionFilter(''); setReportProgramFilter(''); fetchReportSummary(); }}
              onDownloadReport={downloadReport}
              selectedReport={selectedReport}
              setSelectedReport={setSelectedReport}
              reportData={reportData}
              loadingReportData={loadingReportData}
              onPreviewReport={fetchReportData}
              sessions={sessions}
              programs={programs}
              reportSessionFilter={reportSessionFilter}
              setReportSessionFilter={setReportSessionFilter}
              reportSortBy={reportSortBy}
              setReportSortBy={handleReportSortChange}
              reportProgramFilter={reportProgramFilter}
              setReportProgramFilter={setReportProgramFilter}
            />
          )}

          {/* Year Archive */}
          {activeSection === 'archive' && (
            <ArchiveSection />
          )}

          {/* Sessions - History */}
          {activeSection === 'sessions' && activeSubSection === 'history' && (
            <SessionHistorySection
              sessions={sessions}
              getStatusBadgeClass={getStatusBadgeClass}
              onViewSession={fetchSessionDetails}
              onDistribute={handleOpenDistribute}
            />
          )}

        {/* Profit Distribution Modal */}
        {showDistributeModal && selectedSession && (
          <div className="pos-modal-overlay" onClick={() => setShowDistributeModal(false)}>
            <div className="pos-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '500px' }}>
              <h3 style={{ color: 'var(--color-primary)', marginBottom: '16px' }}>
                Distribute Profit: {selectedSession.name}
              </h3>

              <div style={{ background: 'var(--color-bg-input)', padding: '12px', borderRadius: '8px', marginBottom: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <span style={{ color: 'var(--color-text-subtle)' }}>Session Profit:</span>
                  <span style={{ color: 'var(--color-primary)', fontWeight: 'bold' }}>
                    {formatCurrency(selectedSession.profit)}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--color-text-subtle)' }}>Total Allocated:</span>
                  <span style={{
                    color: Math.abs(getTotalDistribution() - selectedSession.profit) < 0.01 ? 'var(--color-primary)' : 'var(--color-warning)',
                    fontWeight: 'bold'
                  }}>
                    {formatCurrency(getTotalDistribution())}
                  </span>
                </div>
                {Math.abs(getTotalDistribution() - selectedSession.profit) >= 0.01 && (
                  <p style={{ color: 'var(--color-warning)', fontSize: '12px', marginTop: '8px' }}>
                    Remaining: {formatCurrency(selectedSession.profit - getTotalDistribution())}
                  </p>
                )}
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ color: 'var(--color-text-muted)', display: 'block', marginBottom: '8px' }}>
                  Allocate to Programs:
                </label>
                {programs.map(program => (
                  <div key={program.id} style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    marginBottom: '8px',
                    background: 'var(--color-bg-input)',
                    padding: '8px 12px',
                    borderRadius: '6px'
                  }}>
                    <span style={{ flex: 1, color: 'var(--color-text-muted)' }}>{program.name}</span>
                    <input
                      type="number"
                      className="input"
                      step="0.01"
                      min="0"
                      value={distributionAmounts[program.id] || ''}
                      onChange={(e) => handleDistributionChange(program.id, e.target.value)}
                      style={{ width: '100px', textAlign: 'right' }}
                    />
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', gap: '4px', marginBottom: '16px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => {
                    const evenSplit = Math.floor(selectedSession.profit / programs.length * 100) / 100;
                    const amounts = {};
                    programs.forEach(p => { amounts[p.id] = evenSplit; });
                    setDistributionAmounts(amounts);
                  }}
                  style={{ flex: 1 }}
                >
                  Even Split
                </button>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => {
                    const amounts = {};
                    programs.forEach(p => { amounts[p.id] = 0; });
                    if (programs.length > 0) {
                      amounts[selectedSession.program_id || programs[0].id] = selectedSession.profit;
                    }
                    setDistributionAmounts(amounts);
                  }}
                  style={{ flex: 1 }}
                >
                  Session Program
                </button>
              </div>

              {error && <div className="error-message" style={{ marginBottom: '12px' }}>{error}</div>}

              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" className="btn" onClick={() => setShowDistributeModal(false)} style={{ flex: 1 }}>
                  Cancel
                </button>
                <button
                  className="btn btn-primary"
                  onClick={handleSubmitDistribution}
                  style={{ flex: 1 }}
                >
                  Save Distribution
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Session Details Modal */}
        {showSessionDetails && selectedSession && (
          <div className="pos-modal-overlay" onClick={() => setShowSessionDetails(false)}>
            <div className="pos-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '700px', maxHeight: '85vh', overflow: 'auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <h3 style={{ color: 'var(--color-primary)', margin: 0 }}>
                  {selectedSession.name}
                  {selectedSession.is_test === 1 && (
                    <span style={{ marginLeft: '8px', padding: '2px 8px', background: 'var(--color-warning)', color: 'var(--color-bg)', fontSize: '12px', borderRadius: '4px' }}>
                      PRACTICE
                    </span>
                  )}
                </h3>
                <button className="btn btn-small" onClick={() => setShowSessionDetails(false)}>Close</button>
              </div>

              {loadingSessionDetails ? (
                <p style={{ textAlign: 'center', color: 'var(--color-text-subtle)' }}>Loading session details...</p>
              ) : (
                <>
                  {/* Session Summary */}
                  <div style={{ background: 'var(--color-bg-input)', padding: '16px', borderRadius: '8px', marginBottom: '16px' }}>
                    <h4 style={{ color: 'var(--color-text-muted)', margin: '0 0 12px 0', fontSize: '14px' }}>Session Summary</h4>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '12px' }}>
                      <div>
                        <p style={{ color: 'var(--color-text-subtle)', fontSize: '11px', margin: 0 }}>Program</p>
                        <p style={{ color: 'var(--color-text-muted)', fontSize: '14px', margin: 0, fontWeight: 'bold' }}>{selectedSession.program_name}</p>
                      </div>
                      <div>
                        <p style={{ color: 'var(--color-text-subtle)', fontSize: '11px', margin: 0 }}>Orders</p>
                        <p style={{ color: 'var(--color-primary)', fontSize: '18px', margin: 0, fontWeight: 'bold' }}>{sessionDetailsData?.total_orders || 0}</p>
                      </div>
                      <div>
                        <p style={{ color: 'var(--color-text-subtle)', fontSize: '11px', margin: 0 }}>Revenue</p>
                        <p style={{ color: 'var(--color-primary)', fontSize: '18px', margin: 0, fontWeight: 'bold' }}>{formatCurrency(sessionDetailsData?.total_revenue || 0)}</p>
                      </div>
                      <div>
                        <p style={{ color: 'var(--color-text-subtle)', fontSize: '11px', margin: 0 }}>Profit</p>
                        <p style={{ color: selectedSession.profit >= 0 ? 'var(--color-primary)' : 'var(--color-danger)', fontSize: '18px', margin: 0, fontWeight: 'bold' }}>
                          {formatCurrency(selectedSession.profit || 0)}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Cash Flow */}
                  <div style={{ background: 'var(--color-bg-input)', padding: '16px', borderRadius: '8px', marginBottom: '16px' }}>
                    <h4 style={{ color: 'var(--color-text-muted)', margin: '0 0 12px 0', fontSize: '14px' }}>Cash Flow</h4>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '13px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--color-text-subtle)' }}>Starting Cash:</span>
                        <span style={{ color: 'var(--color-text-muted)' }}>{formatCurrency(selectedSession.start_total || 0)}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--color-text-subtle)' }}>Ending Cash:</span>
                        <span style={{ color: 'var(--color-text-muted)' }}>{formatCurrency(selectedSession.end_total || 0)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Revenue by Payment Method */}
                  <div style={{ background: 'var(--color-bg-input)', padding: '16px', borderRadius: '8px', marginBottom: '16px' }}>
                    <h4 style={{ color: 'var(--color-text-muted)', margin: '0 0 12px 0', fontSize: '14px' }}>Revenue by Payment Method</h4>
                    <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                      <div style={{ flex: '1 1 100px', background: 'rgba(34, 197, 94, 0.13)', padding: '12px', borderRadius: '6px', textAlign: 'center' }}>
                        <p style={{ color: 'var(--color-primary)', fontSize: '10px', margin: '0 0 4px 0' }}>CASH</p>
                        <p style={{ color: 'var(--color-primary)', fontSize: '18px', margin: 0, fontWeight: 'bold' }}>
                          {formatCurrency(sessionDetailsData?.cash_total || 0)}
                        </p>
                      </div>
                      <div style={{ flex: '1 1 100px', background: 'rgba(0, 214, 50, 0.13)', padding: '12px', borderRadius: '6px', textAlign: 'center' }}>
                        <p style={{ color: 'var(--color-primary)', fontSize: '10px', margin: '0 0 4px 0' }}>CASHAPP</p>
                        <p style={{ color: 'var(--color-primary)', fontSize: '18px', margin: 0, fontWeight: 'bold' }}>
                          {formatCurrency(sessionDetailsData?.cashapp_total || 0)}
                        </p>
                      </div>
                      <div style={{ flex: '1 1 100px', background: 'rgba(107, 28, 209, 0.13)', padding: '12px', borderRadius: '6px', textAlign: 'center' }}>
                        <p style={{ color: 'var(--color-primary)', fontSize: '10px', margin: '0 0 4px 0' }}>ZELLE</p>
                        <p style={{ color: 'var(--color-primary)', fontSize: '18px', margin: 0, fontWeight: 'bold' }}>
                          {formatCurrency(sessionDetailsData?.zelle_total || 0)}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Discounts & COGS */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
                    <div style={{ background: 'var(--color-bg-input)', padding: '16px', borderRadius: '8px' }}>
                      <h4 style={{ color: 'var(--color-warning)', margin: '0 0 12px 0', fontSize: '14px' }}>Discounts & Comps</h4>
                      <div style={{ fontSize: '13px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                          <span style={{ color: 'var(--color-text-subtle)' }}>Total Discounts:</span>
                          <span style={{ color: 'var(--color-warning)' }}>{formatCurrency(sessionDetailsData?.total_discounts || 0)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--color-text-subtle)' }}>Comp Orders:</span>
                          <span style={{ color: 'var(--color-warning)' }}>{sessionDetailsData?.comp_count || 0}</span>
                        </div>
                      </div>
                    </div>
                    <div style={{ background: 'var(--color-bg-input)', padding: '16px', borderRadius: '8px' }}>
                      <h4 style={{ color: 'var(--color-info)', margin: '0 0 12px 0', fontSize: '14px' }}>Cost of Goods Sold</h4>
                      <div style={{ fontSize: '13px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                          <span style={{ color: 'var(--color-text-subtle)' }}>Total COGS:</span>
                          <span style={{ color: 'var(--color-info)' }}>{formatCurrency(sessionDetailsData?.total_cogs || 0)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--color-text-subtle)' }}>Reimbursable:</span>
                          <span style={{ color: 'var(--color-info)' }}>{formatCurrency(sessionDetailsData?.total_cogs_reimbursable || 0)}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Items Sold Breakdown */}
                  {sessionDetailsData?.itemBreakdown && sessionDetailsData.itemBreakdown.length > 0 && (
                    <div style={{ background: 'var(--color-bg-input)', padding: '16px', borderRadius: '8px', marginBottom: '16px' }}>
                      <h4 style={{ color: 'var(--color-text-muted)', margin: '0 0 12px 0', fontSize: '14px' }}>Items Sold</h4>
                      <table style={{ width: '100%', fontSize: '13px' }}>
                        <thead>
                          <tr>
                            <th style={{ textAlign: 'left', color: 'var(--color-text-subtle)', padding: '4px 8px' }}>Item</th>
                            <th style={{ textAlign: 'right', color: 'var(--color-text-subtle)', padding: '4px 8px' }}>Qty</th>
                            <th style={{ textAlign: 'right', color: 'var(--color-text-subtle)', padding: '4px 8px' }}>Revenue</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sessionDetailsData.itemBreakdown.map((item, idx) => (
                            <tr key={idx}>
                              <td style={{ padding: '4px 8px', color: 'var(--color-text)' }}>{item.name}</td>
                              <td style={{ padding: '4px 8px', textAlign: 'right', color: 'var(--color-text-muted)' }}>{item.total_quantity}</td>
                              <td style={{ padding: '4px 8px', textAlign: 'right', color: 'var(--color-primary)' }}>{formatCurrency(item.total_sales)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Order History */}
                  <div style={{ background: 'var(--color-bg-input)', padding: '16px', borderRadius: '8px' }}>
                    <h4 style={{ color: 'var(--color-text-muted)', margin: '0 0 12px 0', fontSize: '14px' }}>
                      Order History ({sessionOrders.length} orders)
                    </h4>
                    {sessionOrders.length === 0 ? (
                      <p style={{ color: 'var(--color-text-subtle)', textAlign: 'center', fontSize: '13px' }}>No orders in this session.</p>
                    ) : (
                      <div style={{ maxHeight: '300px', overflowY: 'auto' }}>
                        {sessionOrders.map(order => (
                          <div
                            key={order.id}
                            style={{
                              background: 'var(--color-bg)',
                              padding: '10px',
                              borderRadius: '6px',
                              marginBottom: '8px',
                              borderLeft: order.is_comp ? '3px solid var(--color-warning)' : order.discount_amount > 0 ? '3px solid var(--color-warning)' : '3px solid var(--color-primary)'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '4px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                <span style={{ color: 'var(--color-text-subtle)', fontSize: '11px' }}>
                                  {new Date(order.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                </span>
                                <span style={{
                                  padding: '2px 6px',
                                  borderRadius: '4px',
                                  fontSize: '10px',
                                  background: order.payment_method === 'cash' ? 'rgba(34, 197, 94, 0.2)' :
                                             order.payment_method === 'cashapp' ? 'rgba(0, 214, 50, 0.2)' : 'rgba(107, 28, 209, 0.2)',
                                  color: order.payment_method === 'cash' ? 'var(--color-primary)' :
                                         order.payment_method === 'cashapp' ? 'var(--color-primary)' : 'rgb(168, 85, 247)'
                                }}>
                                  {order.payment_method === 'cashapp' ? 'CashApp' : order.payment_method === 'zelle' ? 'Zelle' : 'Cash'}
                                </span>
                                {order.is_comp ? (
                                  <span style={{ padding: '2px 6px', borderRadius: '4px', fontSize: '10px', background: 'rgba(234, 179, 8, 0.2)', color: 'var(--color-warning)' }}>
                                    COMP
                                  </span>
                                ) : null}
                              </div>
                              <span style={{ color: 'var(--color-primary)', fontWeight: 'bold', fontSize: '14px' }}>
                                {formatCurrency(order.final_total || order.subtotal)}
                              </span>
                            </div>
                            <p style={{ color: 'var(--color-text)', fontSize: '12px', margin: '4px 0 0 0' }}>
                              {order.items_summary || 'Items not available'}
                            </p>
                            {order.discount_amount > 0 && !order.is_comp && (
                              <p style={{ color: 'var(--color-warning)', fontSize: '11px', margin: '4px 0 0 0' }}>
                                Discount: -{formatCurrency(order.discount_amount)}
                                {order.discount_reason && ` (${order.discount_reason})`}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Inventory Verification Modal */}
        {showVerificationModal && (
          <InventoryVerificationModal
            items={inventoryItems.filter(item => item.active && item.track_inventory)}
            onClose={() => setShowVerificationModal(false)}
            onSave={handleSaveVerification}
            isLoading={savingVerification}
          />
        )}

        {/* Session Start Inventory Modal */}
        {showSessionStartInventory && newlyCreatedSessionId && (
          <div className="pos-modal-overlay" onClick={handleSessionStartInventorySkip}>
            <div className="pos-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '900px', maxHeight: '90vh', overflowY: 'auto' }}>
              <SessionStartInventory
                sessionId={newlyCreatedSessionId}
                onComplete={handleSessionStartInventoryComplete}
                onSkip={handleSessionStartInventorySkip}
              />
            </div>
          </div>
        )}

        </div>
      </div>
    </div>
  );
}

export default CashBoxAdmin;
