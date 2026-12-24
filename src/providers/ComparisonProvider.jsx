'use client';

import { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { useToast } from '@/hooks/useToast';

export const ComparisonContext = createContext(null);

/** Maximum number of materials that can be compared side-by-side. */
export const MAX_COMPARE = 4;
const STORAGE_KEY = 'scholarmarket-comparison';

function getMaterialId(material) {
  return material?._id || material?.id;
}

function normalizeMaterials(materials) {
  if (!Array.isArray(materials)) return [];

  const seen = new Set();
  return materials
    .filter((material) => material && typeof material === 'object')
    .filter((material) => {
      const id = getMaterialId(material);
      if (!id || seen.has(String(id))) return false;
      seen.add(String(id));
      return true;
    })
    .slice(0, MAX_COMPARE);
}

export function ComparisonProvider({ children }) {
  const [comparedItems, setComparedItems] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const toast = useToast();

  useEffect(() => {
    let restoredItems = [];
    let shouldOpenComparison = false;

    try {
      const sharedItems = new URLSearchParams(window.location.search).get('items');
      if (sharedItems) {
        restoredItems = normalizeMaterials(JSON.parse(sharedItems));
        shouldOpenComparison = restoredItems.length > 0;
      } else {
        const savedItems = window.localStorage.getItem(STORAGE_KEY);
        restoredItems = normalizeMaterials(savedItems ? JSON.parse(savedItems) : []);
      }
    } catch (error) {
      console.error('Unable to restore the comparison list:', error);
    }

    setComparedItems(restoredItems);
    setIsModalOpen(shouldOpenComparison);
    setIsHydrated(true);
  }, []);

  useEffect(() => {
    if (!isHydrated) return;

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(comparedItems));
    } catch (error) {
      console.error('Unable to save the comparison list:', error);
    }
  }, [comparedItems, isHydrated]);

  const addToComparison = useCallback((material) => {
    // Standardize object properties in case of id/_id mismatch
    const materialId = getMaterialId(material);
    if (!materialId) return;

    setComparedItems((prev) => {
      // Avoid duplicate additions
      if (prev.some((item) => String(getMaterialId(item)) === String(materialId))) {
        toast.show({
          title: 'Already Added',
          message: `"${material.title}" is already in your comparison list.`,
          type: 'info',
          duration: 3000,
        });
        return prev;
      }

      // Enforce the strict maximum boundary of MAX_COMPARE materials
      if (prev.length >= MAX_COMPARE) {
        toast.show({
          title: 'Comparison Limit Reached',
          message: `You can only contrast up to ${MAX_COMPARE} resources side-by-side.`,
          type: 'error',
          duration: 4000,
        });
        return prev;
      }

      toast.show({
        title: 'Added to Comparison',
        message: `"${material.title}" added to your comparison.`,
        type: 'success',
        duration: 3000,
      });

      return [...prev, material];
    });
  }, [toast]);

  const removeFromComparison = useCallback((id) => {
    setComparedItems((prev) => {
      const removed = prev.find((item) => String(getMaterialId(item)) === String(id));
      if (removed) {
        toast.show({
          title: 'Removed from Comparison',
          message: `"${removed.title}" removed.`,
          type: 'info',
          duration: 2000,
        });
      }
      return prev.filter((item) => String(getMaterialId(item)) !== String(id));
    });
  }, [toast]);

  const clearComparison = useCallback(() => {
    setComparedItems([]);
    toast.show({
      title: 'Comparison Cleared',
      message: 'All items removed from contrast.',
      type: 'info',
      duration: 2000,
    });
  }, [toast]);

  const openComparisonModal = useCallback(() => {
    if (comparedItems.length === 0) {
      toast.show({
        title: 'Empty List',
        message: 'Please add at least one material to compare first.',
        type: 'info',
        duration: 3000,
      });
      return;
    }
    setIsModalOpen(true);
  }, [comparedItems, toast]);

  const closeComparisonModal = useCallback(() => {
    setIsModalOpen(false);
  }, []);

  const value = {
    comparedItems,
    isModalOpen,
    addToComparison,
    removeFromComparison,
    clearComparison,
    openComparisonModal,
    closeComparisonModal,
  };

  return (
    <ComparisonContext.Provider value={value}>
      {children}
    </ComparisonContext.Provider>
  );
}

export function useComparison() {
  const context = useContext(ComparisonContext);
  if (!context) {
    throw new Error('useComparison must be used within a ComparisonProvider');
  }
  return context;
}
