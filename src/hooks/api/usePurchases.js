import { useQuery, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { purchaseService } from '@/services/purchaseService';
import { createIdempotencyAttemptManager } from '@/lib/api/clientIdempotency';
import { queryKeys } from '@/lib/query/queryKeys';
import { nextCursorParam } from '@/lib/pagination/query';

/**
 * Fetches the authenticated user's purchase history.
 *
 * @returns {object} A react-query result containing an array of past purchases.
 */
export function usePurchaseHistory() {
  return useInfiniteQuery({
    queryKey: queryKeys.purchases.history(),
    queryFn: ({ pageParam }) => purchaseService.getPurchaseHistory(pageParam),
    initialPageParam: null,
    getNextPageParam: nextCursorParam,
  });
}

/**
 * Fetches the authenticated buyer's purchased-materials library (purchase
 * records merged with material metadata) for the Purchases dashboard tab.
 *
 * @returns {object} A react-query result containing an array of purchased materials.
 */
export function usePurchasedMaterials() {
  return useInfiniteQuery({
    queryKey: queryKeys.purchases.library(),
    queryFn: ({ pageParam }) => purchaseService.getPurchasedMaterials(pageParam),
    initialPageParam: null,
    getNextPageParam: nextCursorParam,
    staleTime: 60 * 1000,
  });
}

/**
 * Checks whether a specific address has purchased entitlement to a given material.
 *
 * @param {string} materialId - The ID of the material to check.
 * @param {string} address - The wallet address to check entitlement for.
 * @returns {object} A react-query result containing the entitlement status.
 */
export function useCheckEntitlement(materialId, address) {
  return useQuery({
    queryKey: queryKeys.purchases.entitlement(materialId, address),
    queryFn: () => purchaseService.checkEntitlement(materialId, address),
    enabled: !!materialId && !!address,
  });
}

/**
 * Mutation hook that initiates a checkout intent with tax estimation.
 *
 * Generates a stable `Idempotency-Key` per attempt, reuses it across retries
 * of the same payload, and rotates on new attempts or payload changes.
 *
 * @returns {object} A react-query mutation object. Call `mutate(checkoutData)` to initiate checkout.
 */
export function useInitiateCheckout() {
  const [attemptManager] = useState(() => createIdempotencyAttemptManager());

  const mutation = useMutation({
    mutationFn: async (checkoutData) => {
      const idempotencyKey = attemptManager.getKeyForPayload(checkoutData);
      const result = await purchaseService.initiateCheckout(checkoutData, { idempotencyKey });
      attemptManager.markSucceeded();
      return result;
    },
  });

  const { reset: resetMutation } = mutation;
  const reset = useCallback(() => {
    attemptManager.reset();
    resetMutation();
  }, [attemptManager, resetMutation]);

  return {
    ...mutation,
    reset,
    getIdempotencyKey: () => attemptManager.getCurrentKey(),
  };
}

/**
 * Mutation hook that records a new material purchase.
 *
 * Generates a stable `Idempotency-Key` per attempt, reuses it across retries
 * of the same payload, and rotates on new attempts or payload changes.
 * Invalidates the purchase history and relevant entitlement caches on success.
 *
 * @returns {object} A react-query mutation object. Call `mutate(purchaseData)` to record a purchase.
 */
export function useCreatePurchase() {
  const queryClient = useQueryClient();
  const [attemptManager] = useState(() => createIdempotencyAttemptManager());

  const mutation = useMutation({
    mutationFn: async (purchaseData) => {
      const idempotencyKey = attemptManager.getKeyForPayload(purchaseData);
      const result = await purchaseService.createPurchase(purchaseData, { idempotencyKey });
      attemptManager.markSucceeded();
      return result;
    },
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.purchases.all });
      // Invalidate specific entitlement check if materialId is known
      if (variables.materialId) {
        queryClient.invalidateQueries({
          predicate: (query) =>
            Array.isArray(query.queryKey) &&
            query.queryKey[0] === 'purchases' &&
            query.queryKey[1] === 'entitlement' &&
            query.queryKey[2] === variables.materialId,
        });
      }
    },
  });

  const { reset: resetMutation } = mutation;
  const reset = useCallback(() => {
    attemptManager.reset();
    resetMutation();
  }, [attemptManager, resetMutation]);

  return {
    ...mutation,
    reset,
    getIdempotencyKey: () => attemptManager.getCurrentKey(),
  };
}

/**
 * Mutation hook that initiates an access request for a material.
 *
 * Invalidates the relevant entitlement cache on success.
 *
 * @returns {object} A react-query mutation object. Call `mutate({ materialId, ... })` to start the access request.
 */
export function useStartAccessRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: purchaseService.startAccessRequest,
    onSuccess: (_data, variables) => {
      if (variables.materialId) {
        queryClient.invalidateQueries({
          predicate: (query) =>
            Array.isArray(query.queryKey) &&
            query.queryKey[0] === 'purchases' &&
            query.queryKey[1] === 'entitlement' &&
            query.queryKey[2] === variables.materialId,
        });
      }
    },
  });
}
