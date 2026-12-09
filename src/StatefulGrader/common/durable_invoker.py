"""Async Lambda invocation helper for WebSocket command execution."""
import json
from typing import Any, Dict, Optional
import uuid

import boto3


def invoke_async_command(
    function_arn: str,
    payload: Dict[str, Any],
    *,
    lambda_client: Any = None,
    execution_name: Optional[str] = None,
) -> str:
    """Trigger the async/durable game command Lambda with InvocationType='Event'."""
    if not function_arn:
        raise ValueError("GameCommandFunctionArn is not configured")
    client = lambda_client or boto3.client("lambda")
    invoke_kwargs: Dict[str, Any] = {
        "FunctionName": function_arn,
        "InvocationType": "Event",
        "Payload": json.dumps(payload).encode("utf-8"),
    }
    if execution_name:
        invoke_kwargs["DurableExecutionName"] = execution_name
    try:
        resp = client.invoke(**invoke_kwargs)
    except TypeError:
        # Older botocore / mock clients may not accept DurableExecutionName.
        invoke_kwargs.pop("DurableExecutionName", None)
        resp = client.invoke(**invoke_kwargs)
    return str(resp.get("ResponseMetadata", {}).get("RequestId") or execution_name or uuid.uuid4())
