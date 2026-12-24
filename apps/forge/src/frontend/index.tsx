import { invoke } from "@forge/bridge";
import ForgeReconciler, {
  CheckboxGroup,
  Heading,
  Label,
  RadioGroup,
  SectionMessage,
  Stack,
  Text,
  TextArea,
  Button,
} from "@forge/react";
import React, { useEffect, useState } from "react";

import {
  CONFIGURATION_STATES,
  type Configuration,
  MAX_DETAILS_LENGTH,
  reachableStates,
  reasonsFor,
} from "../configuration-state";
import type { SaveConfigurationResponse } from "../configuration-store";

// Without invoke metadata the bridge resolves to the resolver's return value.
async function call<T>(functionKey: string, payload?: Configuration) {
  return (await invoke(functionKey, payload)) as T;
}

type Status = { appearance: "success" | "error"; message: string };

function failure(error: unknown): Status {
  return {
    appearance: "error",
    message: error instanceof Error ? error.message : "The request failed.",
  };
}

function StatusMessage({ status }: { status: Status | undefined }) {
  return status ? (
    <SectionMessage appearance={status.appearance}>
      <Text>{status.message}</Text>
    </SectionMessage>
  ) : null;
}

const App = () => {
  const [saved, setSaved] = useState<Configuration | undefined>();
  const [draft, setDraft] = useState<Configuration | undefined>();
  const [status, setStatus] = useState<Status | undefined>();

  useEffect(() => {
    call<Configuration>("getConfiguration")
      .then((configuration) => {
        setSaved(configuration);
        setDraft(configuration);
      })
      .catch((error: unknown) => setStatus(failure(error)));
  }, []);

  if (!saved || !draft) {
    return status ? <StatusMessage status={status} /> : <Text>Loading...</Text>;
  }

  const reachable = reachableStates(saved.state);
  const reasons = reasonsFor(draft.state);

  const save = async () => {
    try {
      const response = await call<SaveConfigurationResponse>(
        "saveConfiguration",
        draft,
      );
      if ("configuration" in response) {
        setSaved(response.configuration);
        setDraft(response.configuration);
        setStatus({ appearance: "success", message: "Configuration saved." });
      } else {
        setStatus({
          appearance: "error",
          message: response.problem.detail ?? "The change was rejected.",
        });
      }
    } catch (error) {
      setStatus(failure(error));
    }
  };

  return (
    <Stack space="space.200">
      <Heading size="large">Agent Simulator configuration</Heading>
      <Text>
        Last reported state: {saved.state}. Saving reports the state to Jira
        through the Agent Configuration State API. A new agent starts as
        NEVER_CONFIGURED, which Atlassian sets and nobody can report. From there
        it can only move to CONFIGURED or CONFIGURED_WITH_WARNINGS. After that
        it moves between NOT_CONFIGURED, CONFIGURED, and
        CONFIGURED_WITH_WARNINGS. Only the state is reported to Jira. The
        reasons and details stay on this page.
      </Text>
      <Text weight="bold">configurationState</Text>
      <RadioGroup
        name="configurationState"
        value={draft.state}
        options={CONFIGURATION_STATES.map((state) => ({
          name: "configurationState",
          label: state,
          value: state,
          isDisabled: !reachable.includes(state),
        }))}
        onChange={(event) => {
          const state = CONFIGURATION_STATES.find(
            (candidate) => candidate === event.target.value,
          );
          if (state) {
            setDraft({
              ...draft,
              state,
              reasons: reasonsFor(state).filter((reason) =>
                draft.reasons.includes(reason),
              ),
            });
          }
        }}
      />
      {reasons.length > 0 && (
        <>
          <Text weight="bold">configurationStateReason</Text>
          <CheckboxGroup
            name="configurationStateReason"
            value={draft.reasons}
            options={reasons.map((reason) => ({
              label: reason,
              value: reason,
            }))}
            onChange={(selected) =>
              setDraft({
                ...draft,
                reasons: reasons.filter((reason) => selected.includes(reason)),
              })
            }
          />
        </>
      )}
      <Label labelFor="details">
        Details (up to {MAX_DETAILS_LENGTH} characters)
      </Label>
      <TextArea
        id="details"
        value={draft.details}
        onChange={(event) =>
          setDraft({ ...draft, details: event.target.value ?? "" })
        }
      />
      <StatusMessage status={status} />
      <Button
        appearance="primary"
        isDisabled={!reachable.includes(draft.state)}
        onClick={save}
      >
        Save
      </Button>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
