import boto3


def test_check(json_input):
    sqs = boto3.client("sqs", region_name=json_input["aws_region"])
    url = sqs.get_queue_url(QueueName=json_input["queue_name"])["QueueUrl"]
    attrs = sqs.get_queue_attributes(QueueUrl=url, AttributeNames=["VisibilityTimeout"])["Attributes"]
    actual = attrs.get("VisibilityTimeout")
    assert actual == "90", f"Expected VisibilityTimeout=90 for {json_input['queue_name']}, got {actual}"
