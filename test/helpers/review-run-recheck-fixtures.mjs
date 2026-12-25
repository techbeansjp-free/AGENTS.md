// The shared setup of the test_review_run_02_recheck test files, moved unchanged from test_review_run_02_recheck.mjs when it was split.
import {runVerification} from '../../src/review-run.mjs';
export const runVerificationWith=(args,run,platform=process.platform)=>runVerification({...args,run,platform});
