(set-logic QF_LIRA)

(declare-const lens Int)
(declare-const isRetracted Bool)
(declare-const hasSevereGuardrail Bool)
(declare-const hasAnyGuardrail Bool)
(declare-const hasProof Bool)
(declare-const proofInconclusive Bool)
(declare-const proofMismatch Bool)
(declare-const hasSpectraR2 Bool)
(declare-const secondDiffR Real)
(declare-const hasControlR2 Bool)
(declare-const controlR2 Real)
(declare-const hasResiduals Bool)
(declare-const relRes Real)
(declare-const ctrlRelRes Real)
(declare-const hasPixel Bool)
(declare-const overlapping Bool)
(declare-const centerR Real)
(declare-const maxControlR Real)
(declare-const hasQuadMinR Bool)
(declare-const quadMinR Real)
(declare-const hasSheet Bool)
(declare-const hasFormulaCells Bool)
(declare-const possibleAxis Bool)
(declare-const locationLen Int)
(declare-const testedCount Int)
(declare-const hasAccusatoryTerms Bool)
(declare-const hasExistingFinding Bool)
(declare-const hasPublisherUpdates Bool)

(assert (and (>= lens 1) (<= lens 5)))
(assert (>= locationLen 0))
(assert (>= testedCount 0))
(assert (>= relRes 0.0))
(assert (=> hasResiduals (> ctrlRelRes 0.0)))
(assert (=> hasSevereGuardrail hasAnyGuardrail))

(define-fun isImageOrSpectra () Bool (or (= lens 1) (= lens 2)))
(define-fun isSpectra () Bool (= lens 2))
(define-fun isImage () Bool (= lens 1))
(define-fun isSheet () Bool (= lens 3))

(define-fun blockRetracted () Bool isRetracted)
(define-fun blockGuardrail () Bool (and hasSevereGuardrail isImageOrSpectra))
(define-fun warnGuardrail () Bool (and hasAnyGuardrail (not blockGuardrail)))

(define-fun blockProof () Bool (and hasProof (or proofInconclusive (not proofMismatch))))

(define-fun residualSeparated () Bool (and hasResiduals (<= relRes (* ctrlRelRes 0.01))))
(define-fun residualComparable () Bool (and hasResiduals (> relRes (* ctrlRelRes 0.1))))
(define-fun spectraCloseToControl () Bool (and hasControlR2 (< (- secondDiffR controlR2) 0.03)))

(define-fun blockSpectra () Bool
  (and isSpectra hasSpectraR2
       (or (< secondDiffR 0.75)
           (and (>= secondDiffR 0.75) spectraCloseToControl (not residualSeparated) residualComparable))))

(define-fun warnSpectra () Bool
  (and isSpectra hasSpectraR2 (>= secondDiffR 0.75)
       (or (and spectraCloseToControl (not residualSeparated) (not residualComparable))
           (and (not spectraCloseToControl) (< secondDiffR 0.9)))))

(define-fun pixelMargin () Real (- centerR maxControlR))
(define-fun blockPixel () Bool
  (and isImage hasPixel
       (or overlapping (< centerR 0.8) (<= pixelMargin 0.04))))
(define-fun warnPixel () Bool
  (and isImage hasPixel (not blockPixel) hasQuadMinR (< quadMinR 0.55)))

(define-fun blockSheet () Bool (and isSheet hasSheet hasFormulaCells))
(define-fun warnSheet () Bool (and isSheet hasSheet (not hasFormulaCells) possibleAxis))

(define-fun blockLocation () Bool (< locationLen 3))
(define-fun warnCompeting () Bool (= testedCount 0))
(define-fun warnTone () Bool hasAccusatoryTerms)
(define-fun warnPrior () Bool hasExistingFinding)
(define-fun warnUpdates () Bool (and (not isRetracted) hasPublisherUpdates))

(define-fun b2i ((b Bool)) Int (ite b 1 0))

(define-fun blockerCount () Int
  (+ (b2i blockRetracted) (b2i blockGuardrail) (b2i blockProof)
     (b2i blockSpectra) (b2i blockPixel) (b2i blockSheet) (b2i blockLocation)))

(define-fun warningCount () Int
  (+ (b2i warnGuardrail) (b2i warnSpectra) (b2i warnPixel) (b2i warnSheet)
     (b2i warnCompeting) (b2i warnTone) (b2i warnPrior) (b2i warnUpdates)))

(define-fun statusPass () Bool (and (= blockerCount 0) (= warningCount 0)))
(define-fun statusBlock () Bool (> blockerCount 0))
(define-fun rawScore () Int (- 100 (+ (* blockerCount 40) (* warningCount 12))))
(define-fun readinessScore () Int (ite (< rawScore 0) 0 (ite (> rawScore 100) 100 rawScore)))

(echo "check_1_sanity_pass_is_reachable")
(push)
(assert statusPass)
(check-sat)
(pop)

(echo "check_2_retracted_never_passes")
(push)
(assert (and isRetracted (not statusBlock)))
(check-sat)
(pop)

(echo "check_3_consistent_or_inconclusive_proof_always_blocks")
(push)
(assert (and hasProof (or proofInconclusive (not proofMismatch)) (not statusBlock)))
(check-sat)
(pop)

(echo "check_4_overlapping_or_weak_pixel_always_blocks")
(push)
(assert (and isImage hasPixel (or overlapping (< centerR 0.8) (<= (- centerR maxControlR) 0.04)) (not statusBlock)))
(check-sat)
(pop)

(echo "check_5_low_r2_or_smooth_control_spectra_always_blocks")
(push)
(assert (and isSpectra hasSpectraR2
             (or (< secondDiffR 0.75)
                 (and hasControlR2 (< (- secondDiffR controlR2) 0.03) hasResiduals (> relRes (* ctrlRelRes 0.1))))
             (not statusBlock)))
(check-sat)
(pop)

(echo "check_6_spectra_residual_branches_disjoint")
(push)
(assert (and residualSeparated residualComparable))
(check-sat)
(pop)

(echo "check_7_formula_cells_always_block")
(push)
(assert (and isSheet hasSheet hasFormulaCells (not statusBlock)))
(check-sat)
(pop)

(echo "check_8_missing_location_always_blocks")
(push)
(assert (and (< locationLen 3) (not statusBlock)))
(check-sat)
(pop)

(echo "check_9_pass_requires_competing_explanations_and_neutral_tone")
(push)
(assert (and statusPass (or (= testedCount 0) hasAccusatoryTerms)))
(check-sat)
(pop)

(echo "check_10_readiness_score_bounded")
(push)
(assert (or (< readinessScore 0) (> readinessScore 100)))
(check-sat)
(pop)

(declare-const challenges Int)
(declare-const matchedOtherAccounts Int)
(declare-const bothAccountsNamed Bool)
(declare-const bothMethodsKnown Bool)
(declare-const manualVerifier Bool)
(declare-const differentFamilies Bool)
(define-fun eligiblePair () Bool (and bothAccountsNamed bothMethodsKnown (> matchedOtherAccounts 0)))
(define-fun hasHumanVerifier () Bool (and eligiblePair manualVerifier))
(define-fun hasCrossModelVerifier () Bool (and eligiblePair differentFamilies))
(assert (>= challenges 0))
(assert (>= matchedOtherAccounts 0))


(define-fun indStatus () Int
  (ite (> challenges 0) 0
  (ite (and hasHumanVerifier (> matchedOtherAccounts 0)) 1
  (ite hasCrossModelVerifier 2
  (ite (> matchedOtherAccounts 0) 3 4)))))

(echo "check_11_challenge_forces_disputed")
(push)
(assert (and (> challenges 0) (not (= indStatus 0))))
(check-sat)
(pop)

(echo "check_12_same_model_repeat_never_promoted")
(push)
(assert (and (= challenges 0) (> matchedOtherAccounts 0) (not hasHumanVerifier) (not hasCrossModelVerifier) (not (= indStatus 3))))
(check-sat)
(pop)

(echo "check_13_self_only_verification_stays_single_reader")
(push)
(assert (and (= challenges 0) (= matchedOtherAccounts 0) (not (= indStatus 4))))
(check-sat)
(pop)

(echo "check_14_missing_provenance_never_promoted")
(push)
(assert (and (or (not bothAccountsNamed) (not bothMethodsKnown)) (or (= indStatus 1) (= indStatus 2))))
(check-sat)
(pop)

(echo "check_15_attributed_manual_match_promoted")
(push)
(assert (and (= challenges 0) bothAccountsNamed bothMethodsKnown (> matchedOtherAccounts 0) manualVerifier (not (= indStatus 1))))
(check-sat)
(pop)
